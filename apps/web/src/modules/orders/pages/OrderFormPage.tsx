import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams, useBlocker } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Save, FileText, Calendar, DollarSign, Repeat, X, AlertCircle, LayoutGrid, Monitor } from 'lucide-react';
import { FormProvider, useForm } from 'react-hook-form';
import { useOrder, useCreateOrder, useUpdateOrder } from '../hooks/useOrders';
import { api } from '../../../shared/api/client';
import { useOrderFormDraft, clearOrderDraft } from '../hooks/useOrderFormDraft';
import { useClients } from '../../clients/hooks/useClients';
import { calculateOrderFinancialSummary } from '../utils/orderFinancialSummary';
import { formatOrderNumber } from '../utils/orderNumberFormat';
import { daysBetween, isEndDateBeforeStartDate } from '../../../shared/utils/dateHelpers';
import {
  Order,
  OrderStage,
  OrderEquipmentItem,
  OrderProductionItem,
  OrderOfferBlock,
  CreateOrderDto,
  UpdateOrderDto,
  normalizeOrderLineDescriptionForSave,
  clampOrderOfferBlockTitle,
  validateOrderOfferBlocksForSave,
  parseStagePlanSetJson,
  serializeStagePlanSet,
  upsertStagePlanScene,
  addStagePlanScene,
  duplicateStagePlanScene,
  removeStagePlanScene,
  renameStagePlanScene,
  findStagePlanScene,
  type StagePlan,
} from '@lama-stage/shared-types';
import OrderOfferBlocksEditor from '../components/OrderOfferBlocksEditor';
import OrderPlanProjectsPanel from '../components/OrderPlanProjectsPanel';
import { randomClientUuid } from '../../../shared/utils/uuid';
import OrderHeaderSection from '../components/OrderHeaderSection';
import OrderScheduleSection from '../components/OrderScheduleSection';
import OrderEquipmentSection from '../components/OrderEquipmentSection';
import OrderProductionSection from '../components/OrderProductionSection';
import OrderTransportSection from '../components/OrderTransportSection';
import OrderFinancialSection from '../components/OrderFinancialSection';
import OrderRecurringSection from '../components/OrderRecurringSection';
import ConfirmationModal from '../../../shared/components/ConfirmationModal';
import StagePlatformsOrderModal from '../components/StagePlatformsOrderModal';
import LedScreensOrderModal from '../components/LedScreensOrderModal';
import {
  applyStagePlanToEquipmentItems,
  duplicateStagePlanSceneEquipmentItems,
  removeStagePlanSceneEquipmentItems,
  renameStagePlanSceneEquipmentItems,
  stagePlanLineMatchesScene,
} from '../../toolbox/utils/applyStagePlanToOrder'
import {
  applyLedScreenToEquipmentItems,
  duplicateLedScreenEntryEquipmentItems,
  removeLedScreenEntryEquipmentItems,
  renameLedScreenEntryEquipmentItems,
} from '../../toolbox/utils/applyLedScreenToOrder'
import {
  addLedScreenSetEntry,
  duplicateLedScreenSetEntry,
  findLedScreenSetEntry,
  parseLedScreenSetJson,
  removeLedScreenSetEntry,
  renameLedScreenSetEntry,
  serializeLedScreenSet,
  upsertLedScreenSetEntry,
} from '../../toolbox/utils/ledScreenPlanSet'
import type { LedScreenProjectPayload } from '../../toolbox/calculators/ledScreen'
import { listStagePlanRoleMaps } from '../../toolbox/api/stagePlanRoleMaps.api';
import { upsertStagePlanProjectForOrder } from '../../toolbox/api/stagePlanProjects.api';
import { useEquipment } from '../../equipment/hooks/useEquipment';

const UNSAVED_LEAVE_MSG =
  'Masz niezapisane zmiany w zleceniu. Opuścić stronę bez zapisywania?';

const ORDER_FORM_SUBMIT_ERROR_ID = 'order-form-submit-error';
const ORDER_FORM_TOP_ID = 'order-form-top';

/**
 * Po nieudanym Zapisz: przewiń kontener layoutu (`main` overflow) do czerwonego komunikatu.
 * Element może pojawić się dopiero po commitcie React — stąd retry po paint + fallback na kotwicę u góry.
 */
function scrollOrderFormSubmitErrorIntoView() {
  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  };
  const attempt = () =>
    scrollTo(ORDER_FORM_SUBMIT_ERROR_ID) || scrollTo(ORDER_FORM_TOP_ID);

  requestAnimationFrame(() => {
    if (attempt()) return;
    requestAnimationFrame(() => {
      if (attempt()) return;
      window.setTimeout(() => {
        attempt();
      }, 50);
    });
  });
}

/** Przejście z formularza zlecenia na podstronę dokumentów tego samego zlecenia — bez pytania (zapis jest po stronie przycisku). */
function isOrderEditToSameOrderDocumentRoute(fromPath: string, toPath: string): boolean {
  const m = fromPath.match(/^\/orders\/([^/]+)$/);
  if (!m) return false;
  const orderId = m[1];
  if (orderId === 'new') return false;
  return toPath.startsWith(`/orders/${orderId}/`);
}

function mapApiOrderToFormValues(o: any): Partial<Order> {
  const dateStr = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '');
  const toNum = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || fallback;
  return {
    name: o.name ?? '',
    description: o.description ?? '',
    notes: o.notes ?? '',
    status: o.status ?? 'DRAFT',
    venue: o.venue ?? '',
    venuePlaceId: o.venuePlaceId ?? undefined,
    dateFrom: dateStr(o.dateFrom) || new Date().toISOString(),
    dateTo: dateStr(o.dateTo) || new Date().toISOString(),
    clientId: o.clientId ?? o.client?.id ?? '',
    discountGlobal: o.discountGlobal ?? 0,
    vatRate: o.vatRate ?? 23,
    offerValidityDays: o.offerValidityDays ?? 14,
    projectContactKey: o.projectContactKey ?? undefined,
    currency: o.currency ?? 'PLN',
    exchangeRateEur: o.exchangeRateEur ?? undefined,
    orderYear: o.orderYear,
    orderNumber: o.orderNumber,
    offerVersion: o.offerVersion ?? 0,
    offerNumber: o.offerNumber,
    isRecurring: o.isRecurring ?? false,
    recurringConfig: o.recurringConfig,
    stagePlanJson: o.stagePlanJson ?? null,
    ledScreenJson: o.ledScreenJson ?? null,
    parentOrderId: o.parentOrderId,
    stages: Array.isArray(o.stages)
      ? o.stages.map((s: any) => ({
          id: s?.id,
          type: s?.type ?? 'CUSTOM',
          label: s?.label,
          date: dateStr(s?.date) || new Date().toISOString(),
          timeStart: s?.timeStart,
          timeEnd: s?.timeEnd,
          notes: s?.notes,
          sortOrder: toNum(s?.sortOrder, 0),
        }))
      : [],
    equipmentItems: Array.isArray(o.equipmentItems)
      ? o.equipmentItems.map((e: any) => ({
          ...e,
          marginRentalUnits: e.marginRentalUnits != null ? Number(e.marginRentalUnits) : undefined,
          marginRentalUnitCostNet: e.marginRentalUnitCostNet != null ? Number(e.marginRentalUnitCostNet) : undefined,
        }))
      : [],
    productionItems: Array.isArray(o.productionItems)
      ? o.productionItems.map((p: any) => {
          const rateVal = p?.rateValue ?? p?.rate_value;
          const unitsVal = p?.units;
          const numRate = typeof rateVal === 'number' && Number.isFinite(rateVal) ? rateVal : Number(rateVal) || 0;
          const numUnits = typeof unitsVal === 'number' && Number.isFinite(unitsVal) ? unitsVal : Number(unitsVal) || 1;
          return {
            id: p?.id,
            name: p?.name ?? '',
            description: p?.description,
            rateType: p?.rateType ?? 'FLAT',
            rateValue: numRate,
            units: numUnits,
            discount: toNum(p?.discount, 0),
            stageIds: p?.stageIds != null && p?.stageIds !== '' ? String(p.stageIds) : undefined,
            isTransport: !!p?.isTransport,
            isAutoCalculated: p?.isAutoCalculated !== false,
            isSubcontractor: !!p?.isSubcontractor,
            visibleInOffer: p?.visibleInOffer !== false,
            offerBlockId: p?.offerBlockId ?? null,
            sortOrder: toNum(p?.sortOrder, 0),
            marginSubcontractorUnits: p.marginSubcontractorUnits != null ? Number(p.marginSubcontractorUnits) : undefined,
            marginSubcontractorUnitCostNet:
              p.marginSubcontractorUnitCostNet != null ? Number(p.marginSubcontractorUnitCostNet) : undefined,
          };
        })
      : [],
    offerBlocks: Array.isArray(o.offerBlocks)
      ? o.offerBlocks.map((b: any, idx: number) => ({
          id: b?.id,
          orderId: b?.orderId,
          title: b?.title ?? '',
          sortOrder: typeof b?.sortOrder === 'number' ? b.sortOrder : idx,
          stagePlanJson: b?.stagePlanJson ?? null,
          ledScreenJson: b?.ledScreenJson ?? null,
        }))
      : [],
  };
}

function validateOrderPayload(
  payload: {
    name?: string;
    clientId?: string;
    startDate?: Date;
    endDate?: Date;
    offerBlocks?: Array<{ id?: string; title: string }>;
    equipmentItems?: Partial<OrderEquipmentItem>[];
    productionItems?: Partial<OrderProductionItem>[];
  },
  formEquipmentItems?: Partial<OrderEquipmentItem>[]
): string | null {
  if (!payload.name?.trim()) return 'Nazwa zlecenia jest wymagana.';
  if (!payload.clientId) return 'Wybierz klienta.';
  const startDate = payload.startDate ?? new Date();
  const endDate = payload.endDate ?? payload.startDate ?? new Date();
  if (isEndDateBeforeStartDate(startDate, endDate)) {
    return 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia.';
  }
  const rawEq = formEquipmentItems ?? [];
  for (const item of rawEq) {
    const n = typeof item?.name === 'string' ? item.name.trim() : '';
    if (n.length > 0) continue;
    const hasEquipment = Boolean(item?.equipmentId);
    const price = typeof item?.unitPrice === 'number' ? item.unitPrice : Number(item?.unitPrice);
    const hasPrice = Number.isFinite(price) && price > 0;
    if (hasEquipment || hasPrice) {
      return 'Każda pozycja sprzętu z uzupełnionymi danymi musi mieć nazwę.';
    }
  }
  const blockErr = validateOrderOfferBlocksForSave(
    payload.offerBlocks,
    payload.equipmentItems ?? formEquipmentItems,
    payload.productionItems,
  );
  if (blockErr) return blockErr;
  return null;
}

export default function OrderFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [query] = useSearchParams();
  const isEditing = !!id;
  const { data: order, isLoading, isError } = useOrder(id || '');
  const { data: paginatedClients } = useClients({ limit: 500 });
  const clients = paginatedClients?.data ?? [];
  const createOrderMutation = useCreateOrder();
  const updateOrderMutation = useUpdateOrder();
  const [activeSection, setActiveSection] = useState('header');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [documentNavPath, setDocumentNavPath] = useState<string | null>(null);
  const [dismissedHints, setDismissedHints] = useState<Set<string>>(new Set());
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
  const [planActionError, setPlanActionError] = useState<string | null>(null);
  const [stageModal, setStageModal] = useState<{
    offerBlockId: string | null
    blockTitle?: string
    sceneId: string
    sceneName: string
  } | null>(null);
  const [ledModal, setLedModal] = useState<{
    offerBlockId: string | null
    blockTitle?: string
    entryId: string
    entryName: string
  } | null>(null);
  const [pendingNav, setPendingNav] = useState<null | { kind: 'path'; to: string } | { kind: 'blocker' }>(null);
  const submitInFlightRef = useRef(false);
  const allowNextNavigationRef = useRef(false);

  const methods = useForm<Partial<Order>>({
    defaultValues: {
      name: '',
      description: '',
      notes: '',
      status: 'DRAFT',
      venue: '',
      venuePlaceId: undefined,
      dateFrom: new Date().toISOString(),
      dateTo: new Date().toISOString(),
      clientId: '',
      discountGlobal: 0,
      vatRate: 23,
      offerValidityDays: 14,
      projectContactKey: undefined,
      currency: 'PLN',
      exchangeRateEur: undefined,
      isRecurring: false,
      recurringConfig: undefined,
      stagePlanJson: null,
      ledScreenJson: null,
      parentOrderId: undefined,
      stages: [],
      equipmentItems: [],
      productionItems: [],
      offerBlocks: [],
    },
  });

  const { watch, setValue, handleSubmit, formState, getValues, reset } = methods;
  const isSaving = formState.isSubmitting || createOrderMutation.isPending || updateOrderMutation.isPending;

  useOrderFormDraft(id, methods, isEditing, { skipDateRestore: !!query.get('date') });

  // Ostrzeżenie przy zamykaniu karty / odświeżeniu z niezapisanymi zmianami
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (formState.isDirty) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [formState.isDirty]);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => {
      if (allowNextNavigationRef.current) {
        // Jednorazowe przepuszczenie nawigacji (np. /orders/new -> /orders/:id po udanym zapisie).
        allowNextNavigationRef.current = false;
        return false;
      }
      if (!formState.isDirty) return false;
      if (currentLocation.pathname === nextLocation.pathname) return false;
      if (isOrderEditToSameOrderDocumentRoute(currentLocation.pathname, nextLocation.pathname)) {
        return false;
      }
      return true;
    }
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    setPendingNav({ kind: 'blocker' });
    setUnsavedModalOpen(true);
  }, [blocker]);

  // Ładowanie zlecenia z API — nie nadpisuj, gdy użytkownik ma niezapisane zmiany
  useEffect(() => {
    if (!isEditing || !order || !id) return;
    const o = order as any;
    if (o.id !== id) return;
    if (formState.isDirty) return;
    reset(mapApiOrderToFormValues(o));
  }, [isEditing, id, order, formState.isDirty, reset]);

  const tryNavigateAway = useCallback(
    (to: string) => {
      if (formState.isDirty) {
        setPendingNav({ kind: 'path', to });
        setUnsavedModalOpen(true);
        return;
      }
      navigate(to);
    },
    [formState.isDirty, navigate]
  );

  // Przewijanie dokładnie na samą górę przy wejściu na stronę (po "Nowe zlecenie" z kalendarza itd.).
  useEffect(() => {
    const scrollToTop = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    scrollToTop();
    const t1 = setTimeout(scrollToTop, 0);
    const t2 = setTimeout(scrollToTop, 100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [id]);

  // Obsługa wejścia bezpośrednio do sekcji harmonogramu i prefill daty dla nowego zlecenia.
  useEffect(() => {
    if (!isEditing) {
      const date = query.get('date')
      if (date) {
        const isoStart = new Date(`${date}T00:00:00`).toISOString()
        const isoEnd = new Date(`${date}T23:59:59`).toISOString()
        setValue('dateFrom', isoStart as any)
        setValue('dateTo', isoEnd as any)
      }
    }
    if (location.hash === '#schedule') {
      setTimeout(() => {
        scrollToSection('schedule')
      }, 50)
    }
  }, [isEditing, location.hash, query, setValue]);

  const handleOrderChange = useCallback((updates: Partial<Order>) => {
    Object.keys(updates).forEach((key) => {
      setValue(key as any, (updates as any)[key], { shouldDirty: true, shouldTouch: true });
    });
  }, [setValue]);

  const handleStagesChange = useCallback((stages: OrderStage[]) => {
    setValue('stages', stages, { shouldDirty: true, shouldTouch: true });

    const stageDates = (stages || [])
      .map((stage) => (stage?.date ? new Date(stage.date as any) : null))
      .filter((d): d is Date => Boolean(d && !Number.isNaN(d.getTime())));

    if (stageDates.length === 0) return;

    const minDate = new Date(Math.min(...stageDates.map((d) => d.getTime())));
    const maxDate = new Date(Math.max(...stageDates.map((d) => d.getTime())));

    const startIso = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate(), 0, 0, 0, 0).toISOString();
    const endIso = new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate(), 23, 59, 59, 0).toISOString();

    setValue('dateFrom', startIso, { shouldDirty: true, shouldTouch: true });
    setValue('dateTo', endIso, { shouldDirty: true, shouldTouch: true });
  }, [setValue]);

  const handleEquipmentChange = useCallback((items: Partial<OrderEquipmentItem>[]) => {
    setValue('equipmentItems', items, { shouldDirty: true });
  }, [setValue]);

  const handleOfferBlocksChange = useCallback(
    (blocks: Partial<OrderOfferBlock>[]) => {
      const ids = new Set(blocks.map((b) => b.id).filter((id): id is string => typeof id === 'string'));
      setValue('offerBlocks', blocks, { shouldDirty: true, shouldTouch: true });
      const clearOrphan = (offerBlockId?: string | null) =>
        offerBlockId && !ids.has(offerBlockId) ? null : offerBlockId ?? null;
      setValue(
        'equipmentItems',
        ((getValues('equipmentItems') || []) as Partial<OrderEquipmentItem>[]).map((row) => ({
          ...row,
          offerBlockId: clearOrphan(row.offerBlockId),
        })),
        { shouldDirty: true },
      );
      setValue(
        'productionItems',
        ((getValues('productionItems') || []) as Partial<OrderProductionItem>[]).map((row) => ({
          ...row,
          offerBlockId: row.isTransport ? null : clearOrphan(row.offerBlockId),
        })),
        { shouldDirty: true },
      );
    },
    [getValues, setValue],
  );

  const handleProductionChange = useCallback((items: Partial<OrderProductionItem>[]) => {
    const existingTransport = ((watch('productionItems') || []) as Partial<OrderProductionItem>[]).filter((item) => item.isTransport);
    setValue('productionItems', [...items, ...existingTransport], { shouldDirty: true });
  }, [setValue, watch]);

  const handleTransportChange = useCallback((items: Partial<OrderProductionItem>[]) => {
    const existingProduction = ((watch('productionItems') || []) as Partial<OrderProductionItem>[]).filter((item) => !item.isTransport);
    setValue('productionItems', [...existingProduction, ...items], { shouldDirty: true });
  }, [setValue, watch]);

  const patchEquipmentMargin = useCallback(
    (index: number, patch: Partial<OrderEquipmentItem>) => {
      const items = [...((getValues('equipmentItems') || []) as Partial<OrderEquipmentItem>[])];
      if (!items[index]) return;
      items[index] = { ...items[index], ...patch };
      setValue('equipmentItems', items, { shouldDirty: true, shouldTouch: true });
    },
    [getValues, setValue]
  );

  const patchProductionMargin = useCallback(
    (index: number, patch: Partial<OrderProductionItem>) => {
      const items = [...((getValues('productionItems') || []) as Partial<OrderProductionItem>[])];
      if (!items[index]) return;
      items[index] = { ...items[index], ...patch };
      setValue('productionItems', items, { shouldDirty: true, shouldTouch: true });
    },
    [getValues, setValue]
  );

  // Pobierz aktualne dane z formularza
  const formData = watch();
  const stages = watch('stages') || [];
  const equipmentItems = watch('equipmentItems') || [];
  const offerBlocksRaw = watch('offerBlocks') || [];
  const { data: paginatedEquipment } = useEquipment({ page: 1, limit: 500 })
  const equipmentCatalog = paginatedEquipment?.data || []

  const hasOfferBlocks = (offerBlocksRaw as Partial<OrderOfferBlock>[]).length > 0;
  const allProductionItems = watch('productionItems') || [];
  const productionItems = useMemo(
    () => (allProductionItems as Partial<OrderProductionItem>[]).filter((item) => !item.isTransport),
    [allProductionItems]
  );
  const transportItems = useMemo(
    () => (allProductionItems as Partial<OrderProductionItem>[]).filter((item) => item.isTransport),
    [allProductionItems]
  );

  const orderDays = useMemo(() => {
    const from = formData?.dateFrom
    const to = formData?.dateTo
    if (!from || !to) return 1
    return daysBetween(from, to)
  }, [formData?.dateFrom, formData?.dateTo])

  const readStagePlanSetJson = useCallback(
    (offerBlockId: string | null) => {
      if (offerBlockId) {
        const block = (offerBlocksRaw as Partial<OrderOfferBlock>[]).find((item) => item.id === offerBlockId)
        return parseStagePlanSetJson(typeof block?.stagePlanJson === 'string' ? block.stagePlanJson : null)
      }
      return parseStagePlanSetJson(
        typeof formData?.stagePlanJson === 'string' ? formData.stagePlanJson : null
      )
    },
    [offerBlocksRaw, formData?.stagePlanJson]
  )

  const writeStagePlanSetJson = useCallback(
    (offerBlockId: string | null, serialized: string) => {
      if (offerBlockId) {
        const nextBlocks = (offerBlocksRaw as Partial<OrderOfferBlock>[]).map((block) =>
          block.id === offerBlockId ? { ...block, stagePlanJson: serialized } : block
        )
        handleOfferBlocksChange(nextBlocks)
      } else {
        setValue('stagePlanJson', serialized, { shouldDirty: true })
      }
    },
    [offerBlocksRaw, handleOfferBlocksChange, setValue]
  )

  const readLedScreenSetJson = useCallback(
    (offerBlockId: string | null) => {
      if (offerBlockId) {
        const block = (offerBlocksRaw as Partial<OrderOfferBlock>[]).find((item) => item.id === offerBlockId)
        return parseLedScreenSetJson(
          typeof (block as { ledScreenJson?: string | null })?.ledScreenJson === 'string'
            ? (block as { ledScreenJson?: string | null }).ledScreenJson
            : null
        )
      }
      return parseLedScreenSetJson(
        typeof (formData as { ledScreenJson?: string | null })?.ledScreenJson === 'string'
          ? (formData as { ledScreenJson?: string | null }).ledScreenJson
          : null
      )
    },
    [offerBlocksRaw, formData]
  )

  const writeLedScreenSetJson = useCallback(
    (offerBlockId: string | null, serialized: string) => {
      if (offerBlockId) {
        const nextBlocks = (offerBlocksRaw as Partial<OrderOfferBlock>[]).map((block) =>
          block.id === offerBlockId ? { ...block, ledScreenJson: serialized } : block
        )
        handleOfferBlocksChange(nextBlocks)
      } else {
        setValue('ledScreenJson', serialized, { shouldDirty: true })
      }
    },
    [offerBlocksRaw, handleOfferBlocksChange, setValue]
  )

  const stageModalInitialPlan = useMemo(() => {
    if (!stageModal) return null
    const set = readStagePlanSetJson(stageModal.offerBlockId)
    return findStagePlanScene(set, stageModal.sceneId)?.plan ?? null
  }, [stageModal, readStagePlanSetJson])

  const stageModalLinkedToOrder = useMemo(() => {
    if (!stageModal) return false
    const offerBlockId = stageModal.offerBlockId ?? null
    const sceneId = stageModal.sceneId
    const currentSet = readStagePlanSetJson(offerBlockId)
    const primarySceneId = currentSet.scenes[0]?.id ?? sceneId
    return (equipmentItems as Partial<OrderEquipmentItem>[]).some((item) =>
      stagePlanLineMatchesScene(item, { offerBlockId, sceneId, primarySceneId })
    )
  }, [stageModal, readStagePlanSetJson, equipmentItems])

  const ledModalInitialProject = useMemo(() => {
    if (!ledModal) return null
    const set = readLedScreenSetJson(ledModal.offerBlockId)
    return findLedScreenSetEntry(set, ledModal.entryId)?.project ?? null
  }, [ledModal, readLedScreenSetJson])

  const stageOrderLabel = useMemo(() => {
    const name = (formData?.name || order?.name || '').trim()
    if (!name) return undefined
    const year = (order as Order | undefined)?.orderYear
    const number = (order as Order | undefined)?.orderNumber
    if (isEditing && year != null && number != null) {
      return `${formatOrderNumber(year, number)} · ${name}`
    }
    return name
  }, [formData?.name, order, isEditing])

  const persistStagePlanOnly = useCallback(
    async (plan: StagePlan) => {
      if (!stageModal) return
      const offerBlockId = stageModal.offerBlockId ?? null
      const sceneId = stageModal.sceneId
      const sceneName = stageModal.sceneName
      const currentSet = readStagePlanSetJson(offerBlockId)
      const nextSet = upsertStagePlanScene(currentSet, { sceneId, name: sceneName, plan })
      writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(nextSet))

      if (isEditing && id) {
        const orderName = (getValues('name') || order?.name || 'Zlecenie').trim()
        const blockTitle = stageModal.blockTitle?.trim()
        const labelParts = [orderName]
        if (offerBlockId && blockTitle) labelParts.push(blockTitle)
        labelParts.push(sceneName)
        try {
          await upsertStagePlanProjectForOrder(id, {
            name: labelParts.join(' · '),
            plan,
            offerBlockId,
            sceneId,
          })
        } catch {
          // Plan jest w formularzu zlecenia; zapis projektu jest dodatkiem.
        }
      }
    },
    [stageModal, readStagePlanSetJson, writeStagePlanSetJson, isEditing, id, getValues, order?.name]
  )

  const handleSaveStagePlan = useCallback(
    async (plan: StagePlan) => {
      if (!stageModal) return
      setPlanActionError(null)
      await persistStagePlanOnly(plan)
    },
    [stageModal, persistStagePlanOnly]
  )

  const handleApplyStagePlan = useCallback(
    async (plan: StagePlan) => {
      if (!stageModal) return
      const offerBlockId = stageModal.offerBlockId ?? null
      const sceneId = stageModal.sceneId
      const sceneName = stageModal.sceneName
      let roleMaps: Awaited<ReturnType<typeof listStagePlanRoleMaps>> = []
      try {
        roleMaps = await listStagePlanRoleMaps()
      } catch {
        setPlanActionError(
          'Nie udało się wczytać mapowania ról kreatora. Otwórz zębatkę w edytorze i zapisz przepis.'
        )
        return
      }
      const currentSet = readStagePlanSetJson(offerBlockId)
      const primarySceneId = currentSet.scenes[0]?.id ?? sceneId
      const linked = (equipmentItems as Partial<OrderEquipmentItem>[]).some((item) =>
        stagePlanLineMatchesScene(item, { offerBlockId, sceneId, primarySceneId })
      )
      const result = applyStagePlanToEquipmentItems({
        existing: equipmentItems as Partial<OrderEquipmentItem>[],
        plan,
        catalog: equipmentCatalog,
        roleMaps,
        days: Math.max(1, orderDays),
        offerBlockId,
        sceneId,
        sceneName,
        primarySceneId,
      })
      if (result.blockingIssues.length > 0) {
        const applyVerb = linked ? 'zaktualizować w zleceniu' : 'dodać do zlecenia'
        setPlanActionError(
          `Nie można ${applyVerb} — popraw mapowanie (zębatka przy rozpisce):\n` +
            result.blockingIssues
              .slice(0, 8)
              .map((issue) => {
                if (issue.kind === 'unmapped') return `• brak mapowania: ${issue.line.catalogKey}`
                if (issue.kind === 'duplicate_equipment')
                  return `• ten sam sprzęt dla: ${issue.catalogKeys.join(', ')}`
                return `• mapowanie bez sprzętu: ${issue.line.catalogKey}`
              })
              .join('\n')
        )
        return
      }
      setPlanActionError(null)
      handleEquipmentChange(result.items)
      await persistStagePlanOnly(plan)
    },
    [
      stageModal,
      equipmentItems,
      equipmentCatalog,
      orderDays,
      readStagePlanSetJson,
      handleEquipmentChange,
      persistStagePlanOnly,
    ]
  )

  const openStagePlanModal = useCallback(
    (offerBlockId: string | null, blockTitle?: string, sceneId?: string) => {
      let set = readStagePlanSetJson(offerBlockId)
      let targetId = sceneId
      if (!targetId) {
        if (set.scenes.length === 0) {
          const created = addStagePlanScene(set)
          set = created.set
          writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(set))
          targetId = created.scene.id
        } else {
          targetId = set.scenes[0]!.id
        }
      }
      const scene = findStagePlanScene(set, targetId)
      if (!scene) return
      setStageModal({
        offerBlockId,
        blockTitle,
        sceneId: scene.id,
        sceneName: scene.name,
      })
    },
    [readStagePlanSetJson, writeStagePlanSetJson]
  )

  const handleAddStageScene = useCallback(
    (offerBlockId: string | null, blockTitle?: string) => {
      const current = readStagePlanSetJson(offerBlockId)
      const { set, scene } = addStagePlanScene(current)
      writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(set))
      setStageModal({
        offerBlockId,
        blockTitle,
        sceneId: scene.id,
        sceneName: scene.name,
      })
    },
    [readStagePlanSetJson, writeStagePlanSetJson]
  )

  const handleRemoveStageScene = useCallback(
    (offerBlockId: string | null, sceneId: string) => {
      const current = readStagePlanSetJson(offerBlockId)
      if (!current.scenes.some((s) => s.id === sceneId)) return
      const primarySceneId = current.scenes[0]?.id ?? null
      const nextSet = removeStagePlanScene(current, sceneId)
      writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(nextSet))
      handleEquipmentChange(
        removeStagePlanSceneEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          sceneId,
          primarySceneId,
        })
      )
      if (stageModal?.sceneId === sceneId) setStageModal(null)
    },
    [
      readStagePlanSetJson,
      writeStagePlanSetJson,
      handleEquipmentChange,
      equipmentItems,
      stageModal?.sceneId,
    ]
  )

  const handleRenameStageScene = useCallback(
    (offerBlockId: string | null, sceneId: string, name: string) => {
      const current = readStagePlanSetJson(offerBlockId)
      const nextName = name.trim()
      if (!nextName) return
      const next = renameStagePlanScene(current, sceneId, nextName)
      writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(next))
      const primarySceneId = current.scenes[0]?.id ?? null
      handleEquipmentChange(
        renameStagePlanSceneEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          sceneId,
          sceneName: nextName,
          primarySceneId,
        })
      )
      if (stageModal?.sceneId === sceneId) {
        setStageModal((prev) => (prev ? { ...prev, sceneName: nextName } : prev))
      }
    },
    [
      readStagePlanSetJson,
      writeStagePlanSetJson,
      stageModal?.sceneId,
      handleEquipmentChange,
      equipmentItems,
    ]
  )

  const handleDuplicateStageScene = useCallback(
    (offerBlockId: string | null, sceneId: string) => {
      const current = readStagePlanSetJson(offerBlockId)
      const duplicated = duplicateStagePlanScene(current, sceneId)
      if (!duplicated) return
      writeStagePlanSetJson(offerBlockId, serializeStagePlanSet(duplicated.set))
      const primarySceneId = current.scenes[0]?.id ?? null
      handleEquipmentChange(
        duplicateStagePlanSceneEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          sourceSceneId: sceneId,
          targetSceneId: duplicated.scene.id,
          targetSceneName: duplicated.scene.name,
          primarySceneId,
        })
      )
    },
    [
      readStagePlanSetJson,
      writeStagePlanSetJson,
      handleEquipmentChange,
      equipmentItems,
    ]
  )

  const openLedScreensModal = useCallback(
    (offerBlockId: string | null, blockTitle?: string, entryId?: string) => {
      let set = readLedScreenSetJson(offerBlockId)
      let targetId = entryId
      if (!targetId) {
        if (set.entries.length === 0) {
          const created = addLedScreenSetEntry(set)
          set = created.set
          writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(set))
          targetId = created.entry.id
        } else {
          targetId = set.entries[0]!.id
        }
      }
      const entry = findLedScreenSetEntry(set, targetId)
      if (!entry) return
      setLedModal({
        offerBlockId,
        blockTitle,
        entryId: entry.id,
        entryName: entry.name,
      })
    },
    [readLedScreenSetJson, writeLedScreenSetJson]
  )

  const handleAddLedEntry = useCallback(
    (offerBlockId: string | null, blockTitle?: string) => {
      const current = readLedScreenSetJson(offerBlockId)
      const { set, entry } = addLedScreenSetEntry(current)
      writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(set))
      setLedModal({
        offerBlockId,
        blockTitle,
        entryId: entry.id,
        entryName: entry.name,
      })
    },
    [readLedScreenSetJson, writeLedScreenSetJson]
  )

  const handleRemoveLedEntry = useCallback(
    (offerBlockId: string | null, entryId: string) => {
      const current = readLedScreenSetJson(offerBlockId)
      if (!current.entries.some((e) => e.id === entryId)) return
      const primaryEntryId = current.entries[0]?.id ?? null
      const nextSet = removeLedScreenSetEntry(current, entryId)
      writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(nextSet))
      handleEquipmentChange(
        removeLedScreenEntryEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          entryId,
          primaryEntryId,
        })
      )
      if (ledModal?.entryId === entryId) setLedModal(null)
    },
    [
      readLedScreenSetJson,
      writeLedScreenSetJson,
      handleEquipmentChange,
      equipmentItems,
      ledModal?.entryId,
    ]
  )

  const handleRenameLedEntry = useCallback(
    (offerBlockId: string | null, entryId: string, name: string) => {
      const current = readLedScreenSetJson(offerBlockId)
      const nextName = name.trim()
      if (!nextName) return
      const next = renameLedScreenSetEntry(current, entryId, nextName)
      writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(next))
      const primaryEntryId = current.entries[0]?.id ?? null
      handleEquipmentChange(
        renameLedScreenEntryEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          entryId,
          entryName: nextName,
          primaryEntryId,
        })
      )
      if (ledModal?.entryId === entryId) {
        setLedModal((prev) => (prev ? { ...prev, entryName: nextName } : prev))
      }
    },
    [
      readLedScreenSetJson,
      writeLedScreenSetJson,
      handleEquipmentChange,
      equipmentItems,
      ledModal?.entryId,
    ]
  )

  const handleDuplicateLedEntry = useCallback(
    (offerBlockId: string | null, entryId: string) => {
      const current = readLedScreenSetJson(offerBlockId)
      const duplicated = duplicateLedScreenSetEntry(current, entryId)
      if (!duplicated) return
      writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(duplicated.set))
      const primaryEntryId = current.entries[0]?.id ?? null
      handleEquipmentChange(
        duplicateLedScreenEntryEquipmentItems({
          existing: equipmentItems as Partial<OrderEquipmentItem>[],
          offerBlockId,
          sourceEntryId: entryId,
          targetEntryId: duplicated.entry.id,
          targetEntryName: duplicated.entry.name,
          primaryEntryId,
        })
      )
    },
    [
      readLedScreenSetJson,
      writeLedScreenSetJson,
      handleEquipmentChange,
      equipmentItems,
    ]
  )

  const handleApplyLedScreen = useCallback(
    async (project: LedScreenProjectPayload) => {
      if (!ledModal) return
      const offerBlockId = ledModal.offerBlockId ?? null
      const entryId = ledModal.entryId
      const entryName = ledModal.entryName
      let roleMaps: Awaited<ReturnType<typeof listStagePlanRoleMaps>> = []
      try {
        roleMaps = await listStagePlanRoleMaps()
      } catch {
        setPlanActionError(
          'Nie udało się wczytać mapowania LED. Otwórz zębatkę i zapisz przepis (ekran / stabilizacja / procesor).'
        )
        return
      }
      const currentSet = readLedScreenSetJson(offerBlockId)
      const primaryEntryId = currentSet.entries[0]?.id ?? entryId
      const result = applyLedScreenToEquipmentItems({
        existing: equipmentItems as Partial<OrderEquipmentItem>[],
        project,
        catalog: equipmentCatalog,
        roleMaps,
        days: Math.max(1, orderDays),
        offerBlockId,
        entryId,
        entryName,
        primaryEntryId,
      })
      if (result.blockingIssues.length > 0) {
        setPlanActionError(
          `Nie można dodać LED do zlecenia — popraw mapowanie (zębatka):\n` +
            result.blockingIssues
              .slice(0, 8)
              .map((issue) => {
                if (issue.kind === 'unmapped') return `• brak mapowania: ${issue.catalogKey}`
                if (issue.kind === 'duplicate_equipment')
                  return `• ten sam sprzęt dla: ${issue.catalogKeys.join(', ')}`
                return `• mapowanie bez sprzętu: ${issue.catalogKey}`
              })
              .join('\n')
        )
        return
      }
      setPlanActionError(null)
      handleEquipmentChange(result.items)
      const nextSet = upsertLedScreenSetEntry(currentSet, {
        entryId,
        name: entryName,
        project,
      })
      writeLedScreenSetJson(offerBlockId, serializeLedScreenSet(nextSet))
    },
    [
      ledModal,
      equipmentItems,
      equipmentCatalog,
      orderDays,
      readLedScreenSetJson,
      writeLedScreenSetJson,
      handleEquipmentChange,
    ]
  )

  const buildPayload = (data: Partial<Order>): CreateOrderDto | UpdateOrderDto => {
    const toIso = (value: unknown) => {
      if (!value) return undefined
      if (value instanceof Date) return value.toISOString()
      if (typeof value === 'string') {
        const d = new Date(value)
        return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
      }
      return undefined
    }

    const toNumber = (value: unknown, fallback: number) => {
      const n = typeof value === 'number' ? value : Number(value)
      return Number.isFinite(n) ? n : fallback
    }

    const normalizeRecurringConfig = (value: unknown): string | undefined => {
      if (!value) return undefined
      if (typeof value === 'string') return value
      try {
        return JSON.stringify(value)
      } catch {
        return undefined
      }
    }

    const isValidUuid = (s: unknown): s is string =>
      typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);

    const normalizeStages = (list: any[] | undefined) =>
      (Array.isArray(list) ? list : []).map((stage, idx) => ({
        ...(stage?.id && isValidUuid(stage.id) ? { id: stage.id } : {}),
        type: stage?.type || 'CUSTOM',
        label: stage?.label || undefined,
        date: toIso(stage?.date) || new Date().toISOString(),
        timeStart: stage?.timeStart || undefined,
        timeEnd: stage?.timeEnd || undefined,
        notes: stage?.notes || undefined,
        sortOrder: toNumber(stage?.sortOrder, idx),
      }))

    const marginRentalPayload = (item: any) => {
      if (!item?.isRental) return {}
      const u = item?.marginRentalUnits
      const c = item?.marginRentalUnitCostNet
      const nu = Number(u)
      const nc = Number(c)
      if (u != null && c != null && Number.isFinite(nu) && Number.isFinite(nc) && nu > 0 && nc >= 0) {
        return { marginRentalUnits: nu, marginRentalUnitCostNet: nc }
      }
      return {}
    }

    const marginSubPayload = (item: any) => {
      if (!item?.isSubcontractor) return {}
      const u = item?.marginSubcontractorUnits
      const c = item?.marginSubcontractorUnitCostNet
      const nu = Number(u)
      const nc = Number(c)
      if (u != null && c != null && Number.isFinite(nu) && Number.isFinite(nc) && nu > 0 && nc >= 0) {
        return { marginSubcontractorUnits: nu, marginSubcontractorUnitCostNet: nc }
      }
      return {}
    }

    const normalizeEquipmentItems = (list: any[] | undefined) =>
      (Array.isArray(list) ? list : [])
        .map((item, idx) => {
          let pricingRule = item?.pricingRule
          if (typeof pricingRule === 'string') {
            try {
              pricingRule = JSON.parse(pricingRule)
            } catch {
              pricingRule = undefined
            }
          }
          const name = typeof item?.name === 'string' ? item.name.trim() : ''
          return {
            equipmentId: item?.equipmentId || undefined,
            name,
            description: normalizeOrderLineDescriptionForSave(item?.description) || undefined,
            category: item?.category || 'Inne',
            quantity: Math.max(1, Math.round(toNumber(item?.quantity, 1))),
            unitPrice: Math.max(0, toNumber(item?.unitPrice, 0)),
            days: Math.max(1, Math.round(toNumber(item?.days, 1))),
            discount: Math.min(100, Math.max(0, toNumber(item?.discount, 0))),
            pricingRule: pricingRule || undefined,
            visibleInOffer: item?.visibleInOffer !== false,
            isRental: !!item?.isRental,
            sortOrder: toNumber(item?.sortOrder, idx),
            offerBlockId: item?.offerBlockId || undefined,
            dateFrom: toIso(item?.dateFrom),
            dateTo: toIso(item?.dateTo),
            ...marginRentalPayload(item),
          }
        })
        .filter((row) => row.name.length > 0)

    const normalizeOfferBlocks = (list: any[] | undefined) =>
      (Array.isArray(list) ? list : []).map((block, idx) => ({
        id: isValidUuid(block?.id) ? block.id : randomClientUuid(),
        title: clampOrderOfferBlockTitle(block?.title),
        sortOrder: toNumber(block?.sortOrder, idx),
        stagePlanJson: typeof block?.stagePlanJson === 'string' ? block.stagePlanJson : null,
        ledScreenJson: typeof block?.ledScreenJson === 'string' ? block.ledScreenJson : null,
      }))

    const normalizeProductionItems = (list: any[] | undefined) =>
      (Array.isArray(list) ? list : []).map((item, idx) => ({
        ...(item?.id && isValidUuid(item.id) ? { id: item.id } : {}),
        name: item?.name || 'Pozycja produkcji',
        description: normalizeOrderLineDescriptionForSave(item?.description) || undefined,
        rateType: item?.rateType || 'FLAT',
        rateValue: Math.max(0, toNumber(item?.rateValue, 0)),
        units: Math.max(0.01, toNumber(item?.units, 1)),
        discount: Math.min(100, Math.max(0, toNumber(item?.discount, 0))),
        stageIds: item?.stageIds != null && item?.stageIds !== '' ? String(item.stageIds) : undefined,
        isTransport: !!item?.isTransport,
        isAutoCalculated: item?.isAutoCalculated !== false,
        isSubcontractor: !!item?.isSubcontractor,
        visibleInOffer: item?.visibleInOffer !== false,
        sortOrder: toNumber(item?.sortOrder, idx),
        offerBlockId: item?.offerBlockId || undefined,
        ...marginSubPayload(item),
      }))

    const startDateIso = toIso(data.dateFrom) || new Date().toISOString()
    const endDateIso = toIso(data.dateTo) || startDateIso

    const vat = toNumber(data.vatRate, 23);
    const vatRateOffer = (vat === 0 || vat === 23 ? vat : 23) as 0 | 23;
    return {
      name: data.name || '',
      description: data.description || undefined,
      notes: data.notes || undefined,
      status: data.status || 'DRAFT',
      venue: data.venue || undefined,
      venuePlaceId: data.venuePlaceId || undefined,
      startDate: new Date(startDateIso),
      endDate: new Date(endDateIso),
      clientId: data.clientId || '',
      discountGlobal: Math.min(100, Math.max(0, toNumber(data.discountGlobal, 0))),
      vatRate: vatRateOffer,
      offerValidityDays: Math.min(90, Math.max(1, toNumber(data.offerValidityDays, 14))),
      projectContactKey: data.projectContactKey || undefined,
      currency: (data.currency === 'EUR' ? 'EUR' : 'PLN') as 'PLN' | 'EUR',
      exchangeRateEur: data.currency === 'EUR' && data.exchangeRateEur ? toNumber(data.exchangeRateEur, 0) : undefined,
      isRecurring: !!data.isRecurring,
      recurringConfig: normalizeRecurringConfig(data.recurringConfig),
      stagePlanJson: typeof data.stagePlanJson === 'string' ? data.stagePlanJson : null,
      ledScreenJson: typeof data.ledScreenJson === 'string' ? data.ledScreenJson : null,
      parentOrderId: data.parentOrderId || undefined,
      stages: normalizeStages((data?.stages ?? []) as any[]),
      offerBlocks: normalizeOfferBlocks(data.offerBlocks as any[]),
      equipmentItems: normalizeEquipmentItems(data.equipmentItems as any[]),
      productionItems: normalizeProductionItems(data.productionItems as any[]),
    } as CreateOrderDto
  };

  const saveAndNavigateToDocument = useCallback(
    async (targetPath: string) => {
      if (!id) return;
      setSubmitError(null);
      setDocumentNavPath(targetPath);
      // Plany techniczne zawsze zapisujemy przed otwarciem — unikamy martwego PDF
      // gdy dirty state jest spóźniony względem setValue po „Dodaj do zlecenia”.
      const forceSave =
        targetPath.includes('/stage-plan') ||
        targetPath.includes('/led-plan') ||
        formState.isDirty;
      if (!forceSave) {
        setDocumentNavPath(null);
        navigate(targetPath);
        return;
      }
      const payload = buildPayload(getValues() as Partial<Order>);
      const validationError = validateOrderPayload(payload, getValues('equipmentItems') as Partial<OrderEquipmentItem>[] | undefined);
      if (validationError) {
        setSubmitError(validationError);
        setDocumentNavPath(null);
        document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      try {
        const updated = await updateOrderMutation.mutateAsync({ id, data: payload as UpdateOrderDto });
        reset(mapApiOrderToFormValues(updated));
        navigate(targetPath);
      } catch (err: any) {
        const validationDetails = err?.response?.data?.error?.details;
        if (validationDetails?.fieldErrors) {
          const firstFieldError = Object.values(validationDetails.fieldErrors).flat().find(Boolean);
          if (typeof firstFieldError === 'string') {
            setSubmitError(firstFieldError);
            setDocumentNavPath(null);
            document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
        }
        const raw =
          err?.response?.data?.message ??
          err?.response?.data?.error?.message ??
          err?.response?.data?.error ??
          err?.message;
        const msg =
          typeof raw === 'string'
            ? raw
            : typeof raw?.message === 'string'
              ? raw.message
              : 'Nie udało się zapisać zlecenia przed otwarciem dokumentu.';
        setSubmitError(msg);
        document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } finally {
        setDocumentNavPath(null);
      }
    },
    [id, formState.isDirty, getValues, navigate, reset, updateOrderMutation]
  );

  const onSubmit = async () => {
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setSubmitError(null);
    const data = getValues();
    const payload = buildPayload(data as Partial<Order>);
    const validationError = validateOrderPayload(payload, data.equipmentItems as Partial<OrderEquipmentItem>[] | undefined);
    if (validationError) {
      setSubmitError(validationError);
      submitInFlightRef.current = false;
      scrollOrderFormSubmitErrorIntoView();
      return;
    }
    try {
      if (isEditing && id) {
        const updated = await updateOrderMutation.mutateAsync({ id, data: payload as UpdateOrderDto });
        reset(mapApiOrderToFormValues(updated));
      } else {
        const created = await createOrderMutation.mutateAsync(payload as CreateOrderDto);
        clearOrderDraft(undefined);
        if (created?.id) {
          // Zapis nowego zlecenia zmienia URL z /orders/new -> /orders/:id.
          // Reset z odpowiedzi API (pełny detail) – zachowuje spójne id etapów ze stageIds.
          reset(mapApiOrderToFormValues(created));
          allowNextNavigationRef.current = true;
          navigate(`/orders/${created.id}`);
        }
        else navigate('/orders');
      }
    } catch (err: any) {
      const validationDetails = err?.response?.data?.error?.details;
      if (validationDetails?.fieldErrors) {
        const firstFieldError = Object.values(validationDetails.fieldErrors).flat().find(Boolean);
        if (typeof firstFieldError === 'string') {
          setSubmitError(firstFieldError);
          scrollOrderFormSubmitErrorIntoView();
          return;
        }
      }
      const raw =
        err?.response?.data?.message ??
        err?.response?.data?.error?.message ??
        err?.response?.data?.error ??
        err?.message;

      const msg =
        typeof raw === 'string'
          ? raw
          : typeof raw?.message === 'string'
            ? raw.message
            : 'Nie udało się zapisać zlecenia.';

      setSubmitError(msg);
      scrollOrderFormSubmitErrorIntoView();
    } finally {
      submitInFlightRef.current = false;
    }
  };

  const sections = [
    { id: 'header', label: 'Nagłówek', icon: <FileText size={18} /> },
    { id: 'schedule', label: 'Harmonogram', icon: <Calendar size={18} /> },
    { id: 'equipment', label: 'Sprzęt', icon: <FileText size={18} /> },
    { id: 'production', label: 'Produkcja', icon: <FileText size={18} /> },
    { id: 'transport', label: 'Transport', icon: <FileText size={18} /> },
    { id: 'recurring', label: 'Cykliczne', icon: <Repeat size={18} /> },
    { id: 'financial', label: 'Finanse', icon: <DollarSign size={18} /> },
    { id: 'documents', label: 'Dokumenty', icon: <FileText size={18} /> },
  ];

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const element = document.getElementById(sectionId);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const financialSummary = useMemo(
    () => calculateOrderFinancialSummary(formData, equipmentItems, allProductionItems),
    [formData.discountGlobal, formData.vatRate, equipmentItems, allProductionItems]
  );
  const venueMapsUrl = formData.venuePlaceId
    ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(formData.venuePlaceId)}`
    : formData.venue
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formData.venue)}`
      : null

  const venuePlaceId = (formData.venuePlaceId as string) || '';
  const { data: distanceData } = useQuery({
    queryKey: ['places', 'distance', venuePlaceId],
    queryFn: async () => {
      const res = await api.get<{ data: { distanceKm: number | null } }>('/places/distance', { placeId: venuePlaceId });
      return res?.data?.distanceKm ?? null;
    },
    enabled: !!venuePlaceId,
    staleTime: 1000 * 60 * 60,
  });
  const distanceKm = distanceData ?? null;

  // Podpowiedzi (ignorowalne – można zamknąć i pracować dalej)
  const hints = useMemo(() => {
    const list: { id: string; message: string; severity: 'info' | 'warning' }[] = [];
    if (!(formData.name ?? '').trim()) {
      list.push({ id: 'no-name', message: 'Brak nazwy zlecenia.', severity: 'warning' });
    }
    if (!formData.clientId) {
      list.push({ id: 'no-client', message: 'Nie wybrano klienta.', severity: 'warning' });
    }
    if (formData.dateFrom && formData.dateTo && isEndDateBeforeStartDate(formData.dateFrom as string, formData.dateTo as string)) {
      list.push({ id: 'bad-dates', message: 'Data zakończenia jest wcześniejsza niż data rozpoczęcia.', severity: 'warning' });
    }
    if (equipmentItems.length === 0 && productionItems.length === 0) {
      list.push({ id: 'empty-items', message: 'Brak pozycji sprzętu i produkcji – wartość zlecenia będzie 0.', severity: 'info' });
    }
    return list.filter((h) => !dismissedHints.has(h.id));
  }, [formData.name, formData.clientId, formData.dateFrom, formData.dateTo, equipmentItems.length, productionItems.length, dismissedHints]);

  const dismissHint = (hintId: string) => {
    setDismissedHints((prev) => new Set(prev).add(hintId));
  };

  if (isLoading && isEditing) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="text-muted-foreground">Ładowanie zlecenia...</div>
      </div>
    );
  }

  if (isEditing && !isLoading && (isError || !order)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4">
        <p className="text-muted-foreground">Zlecenie nie zostało znalezione lub wystąpił błąd.</p>
        <button
          type="button"
          onClick={() => tryNavigateAway('/orders')}
          className="px-3 py-1.5 border-2 border-primary text-primary rounded text-sm hover:bg-primary/10"
        >
          Powrót do listy zleceń
        </button>
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      {/* noValidate: własne validateOrderPayload zamiast cichego HTML5 (date min / number min poza viewportem). */}
      <form noValidate onSubmit={handleSubmit(() => onSubmit())}>
        <div>
          <div id={ORDER_FORM_TOP_ID} className="flex items-center justify-between mb-4 scroll-mt-2">
            <button
              type="button"
              onClick={() => tryNavigateAway('/orders')}
              className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft size={20} />
              Powrót do listy
            </button>
              <div className="flex gap-2">
              <button
                type="submit"
                disabled={isSaving}
                className="px-3 py-1.5 text-sm border-2 border-primary text-primary bg-transparent rounded font-medium hover:bg-primary/10 transition-colors flex items-center gap-1.5"
              >
                <Save size={18} />
                {isEditing ? 'Zapisz zlecenie' : 'Utwórz zlecenie'}
              </button>
            </div>
          </div>

          {/* Zawsze w DOM — scroll działa zanim React dorysuje treść błędu po setState. */}
          <div
            id={ORDER_FORM_SUBMIT_ERROR_ID}
            role={submitError ? 'alert' : undefined}
            aria-live="polite"
            aria-hidden={!submitError}
            className={
              submitError
                ? 'mb-3 px-3 py-2 rounded bg-red-500/10 border border-red-500/30 text-red-600 text-sm scroll-mt-2'
                : 'sr-only'
            }
          >
            {submitError ?? ''}
          </div>
          <div className="bg-surface rounded-xl border border-border overflow-hidden">
            <div className="p-3 border-b border-border">
              <h1 className="text-xl font-bold">
                {isEditing ? 'Edytuj zlecenie' : 'Nowe zlecenie'}
                {isEditing && (order as any)?.orderNumber != null && (order as any)?.orderYear != null && (
                  <span className="ml-2 font-mono text-primary">
                    {formatOrderNumber((order as any).orderNumber, (order as any).orderYear)}
                  </span>
                )}
              </h1>
              <p className="text-muted-foreground mt-1 text-sm">
                {isEditing
                  ? `Edytujesz zlecenie: ${order?.name || ''}`
                  : 'Wypełnij formularz, aby utworzyć nowe zlecenie'}
              </p>
            </div>

            {/* Sticky: menu sekcji */}
            <div className="sticky top-0 z-10 bg-surface border-b border-border">
              <div className="px-3 py-1.5 flex flex-wrap gap-3">
                {sections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => scrollToSection(section.id)}
                    className={`flex items-center gap-1.5 text-xs transition-colors ${
                      activeSection === section.id
                        ? 'text-foreground font-medium'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {section.icon}
                    {section.label}
                    {activeSection === section.id && (
                      <div className="w-2 h-2 bg-primary rounded-full ml-1" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Podpowiedzi (ignorowalne) */}
            {hints.length > 0 && (
              <div className="px-3 py-2 space-y-1.5">
                {hints.map((h) => (
                  <div
                    key={h.id}
                    className={`flex items-center justify-between gap-2 rounded px-3 py-2 text-sm ${
                      h.severity === 'warning'
                        ? 'bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200'
                        : 'bg-blue-500/10 border border-blue-500/30 text-blue-800 dark:text-blue-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <AlertCircle size={16} />
                      {h.message}
                    </span>
                    <button
                      type="button"
                      onClick={() => dismissHint(h.id)}
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                      title="Ukryj (możesz kontynuować pracę)"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3">
              <div className="max-w-7xl 2xl:max-w-[1600px] mx-auto">
                {/* Sekcja nagłówka - 2 kolumny */}
                <section id="header" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <FileText size={24} />
                    Nagłówek zlecenia
                  </h2>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="lg:col-span-2" />
                    <div>
                      <OrderHeaderSection
                        onChange={handleOrderChange}
                      />
                    </div>
                    <div className="bg-surface-2 rounded-xl border border-border p-3">
                      <h3 className="font-semibold mb-4">Podgląd zlecenia</h3>
                      <div className="space-y-4">
                        <div>
                          <p className="text-sm text-muted-foreground">Nazwa</p>
                          <p className="font-medium">{formData.name || '—'}</p>
                        </div>
                        <div>
                          <p className="text-sm text-muted-foreground">Klient</p>
                          <p className="font-medium truncate" title={clients.find(c => c.id === formData.clientId)?.companyName ?? ''}>
                            {formData.clientId ? (clients.find(c => c.id === formData.clientId)?.companyName ?? 'Wybrany klient') : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-sm text-muted-foreground">Status</p>
                          <span className={`px-3 py-1 text-xs rounded-full ${
                            formData.status === 'DRAFT' ? 'bg-gray-500/20 text-gray-500' :
                            formData.status === 'CONFIRMED' ? 'bg-green-500/20 text-green-500' :
                            formData.status === 'OFFER_SENT' ? 'bg-blue-500/20 text-blue-500' :
                            formData.status === 'COMPLETED' ? 'bg-purple-500/20 text-purple-500' :
                            'bg-gray-500/20 text-gray-500'
                          }`}>
                            {formData.status === 'DRAFT' ? 'Szkic' :
                             formData.status === 'CONFIRMED' ? 'Potwierdzone' :
                             formData.status === 'OFFER_SENT' ? 'Oferta wysłana' :
                             formData.status === 'COMPLETED' ? 'Zakończone' : '—'}
                          </span>
                        </div>
                        <div>
                          <p className="text-sm text-muted-foreground">Miejsce</p>
                          <div className="flex items-center gap-2">
                            <p className="font-medium truncate" title={formData.venue || ''}>
                              {formData.venue || '—'}
                            </p>
                            {venueMapsUrl && (
                              <a
                                href={venueMapsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-primary hover:underline shrink-0"
                              >
                                mapa
                              </a>
                            )}
                          </div>
                          {typeof distanceKm === 'number' && (
                            <p className="text-xs text-muted-foreground mt-1">
                              Odległość od magazynu: <span className="font-medium text-foreground">{distanceKm} km</span> (w jedną stronę)
                            </p>
                          )}
                        </div>
                        <div className="pt-2 border-t border-border space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Netto</span>
                            <span className="font-medium">{financialSummary.netAfterDiscount.toFixed(2)} PLN</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Brutto</span>
                            <span className="font-medium">{financialSummary.grossTotal.toFixed(2)} PLN</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Rabat</span>
                            <span className="text-red-500 font-medium">-{financialSummary.discountAmount.toFixed(2)} PLN</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Zysk</span>
                            <span className={financialSummary.marginPercent >= 0 ? 'text-green-500 font-semibold' : 'text-red-500 font-semibold'}>
                              {financialSummary.marginPercent.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Sekcja harmonogramu */}
                <section id="schedule" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <Calendar size={24} />
                    Harmonogram
                  </h2>
                  <OrderScheduleSection
                    orderDateFrom={typeof formData.dateFrom === 'string' ? formData.dateFrom : undefined}
                    onChange={handleStagesChange}
                  />
                </section>

                <section id="offer-blocks" className="scroll-mt-24 mb-6">
                  {planActionError ? (
                    <div className="mb-2 flex items-start justify-between gap-2 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-xs text-red-300 whitespace-pre-wrap">
                      <span>{planActionError}</span>
                      <button
                        type="button"
                        className="shrink-0 text-red-200/80 hover:text-red-100"
                        onClick={() => setPlanActionError(null)}
                        aria-label="Zamknij"
                      >
                        ×
                      </button>
                    </div>
                  ) : null}
                  <OrderOfferBlocksEditor
                    blocks={(offerBlocksRaw as Partial<OrderOfferBlock>[]) ?? []}
                    onBlocksChange={handleOfferBlocksChange}
                    equipmentItems={equipmentItems as Partial<OrderEquipmentItem>[]}
                    onEquipmentChange={handleEquipmentChange}
                    productionItems={productionItems as Partial<OrderProductionItem>[]}
                    onProductionChange={handleProductionChange}
                    stages={stages}
                    excludeOrderId={id}
                    orderDateFrom={typeof formData.dateFrom === 'string' ? formData.dateFrom : undefined}
                    orderDateTo={typeof formData.dateTo === 'string' ? formData.dateTo : undefined}
                    orderSpanDays={orderDays}
                    onOpenStagePlan={(blockId, blockTitle, sceneId) =>
                      openStagePlanModal(blockId, blockTitle, sceneId)
                    }
                    onAddStageScene={(blockId, blockTitle) => handleAddStageScene(blockId, blockTitle)}
                    onRemoveStageScene={(blockId, sceneId) => handleRemoveStageScene(blockId, sceneId)}
                    onRenameStageScene={(blockId, sceneId, name) =>
                      handleRenameStageScene(blockId, sceneId, name)
                    }
                    onDuplicateStageScene={(blockId, sceneId) =>
                      handleDuplicateStageScene(blockId, sceneId)
                    }
                    onOpenLedScreens={(blockId, blockTitle, entryId) =>
                      openLedScreensModal(blockId, blockTitle, entryId)
                    }
                    onAddLedEntry={(blockId, blockTitle) => handleAddLedEntry(blockId, blockTitle)}
                    onRemoveLedEntry={(blockId, entryId) => handleRemoveLedEntry(blockId, entryId)}
                    onRenameLedEntry={(blockId, entryId, name) =>
                      handleRenameLedEntry(blockId, entryId, name)
                    }
                    onDuplicateLedEntry={(blockId, entryId) =>
                      handleDuplicateLedEntry(blockId, entryId)
                    }
                  />
                </section>

                {!hasOfferBlocks && (
                  <>
                    <section id="equipment" className="scroll-mt-24 mb-6">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-lg font-bold flex items-center gap-2">
                          <FileText size={24} />
                          Wykaz sprzętu
                        </h2>
                      </div>
                      <div className="mb-2 space-y-2">
                        {planActionError ? (
                          <div className="flex items-start justify-between gap-2 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-xs text-red-300 whitespace-pre-wrap">
                            <span>{planActionError}</span>
                            <button
                              type="button"
                              className="shrink-0 text-red-200/80 hover:text-red-100"
                              onClick={() => setPlanActionError(null)}
                              aria-label="Zamknij"
                            >
                              ×
                            </button>
                          </div>
                        ) : null}
                        <OrderPlanProjectsPanel
                          stagePlanJson={
                            typeof formData?.stagePlanJson === 'string' ? formData.stagePlanJson : null
                          }
                          ledScreenJson={
                            typeof (formData as { ledScreenJson?: string | null })?.ledScreenJson ===
                            'string'
                              ? (formData as { ledScreenJson?: string | null }).ledScreenJson
                              : null
                          }
                          offerBlockId={null}
                          onOpenStage={(blockId, blockTitle, sceneId) =>
                            openStagePlanModal(blockId, blockTitle, sceneId)
                          }
                          onAddStage={(blockId, blockTitle) => handleAddStageScene(blockId, blockTitle)}
                          onRenameStage={handleRenameStageScene}
                          onDuplicateStage={handleDuplicateStageScene}
                          onRemoveStage={handleRemoveStageScene}
                          onOpenLed={(blockId, blockTitle, entryId) =>
                            openLedScreensModal(blockId, blockTitle, entryId)
                          }
                          onAddLed={handleAddLedEntry}
                          onRenameLed={handleRenameLedEntry}
                          onDuplicateLed={handleDuplicateLedEntry}
                          onRemoveLed={handleRemoveLedEntry}
                        />
                      </div>
                      <div className="lg:col-span-2">
                        <OrderEquipmentSection
                          items={equipmentItems}
                          onChange={handleEquipmentChange}
                          excludeOrderId={id}
                          orderDateFrom={typeof formData.dateFrom === 'string' ? formData.dateFrom : undefined}
                          orderDateTo={typeof formData.dateTo === 'string' ? formData.dateTo : undefined}
                          orderSpanDays={orderDays}
                        />
                      </div>
                    </section>

                    <section id="production" className="scroll-mt-24 mb-6">
                      <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                        <FileText size={24} />
                        Produkcja i logistyka
                      </h2>
                      <OrderProductionSection
                        items={productionItems}
                        stages={stages}
                        onChange={handleProductionChange}
                      />
                    </section>
                  </>
                )}

                {/* Sekcja transportu */}
                <section id="transport" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <FileText size={24} />
                    Transport
                  </h2>
                  <OrderTransportSection
                    key={id || 'new'}
                    items={transportItems}
                    stages={stages}
                    orderDateFrom={typeof formData.dateFrom === 'string' ? formData.dateFrom : undefined}
                    orderDateTo={typeof formData.dateTo === 'string' ? formData.dateTo : undefined}
                    distanceKm={distanceKm}
                    onChange={handleTransportChange}
                  />
                </section>

                {/* Sekcja zleceń cyklicznych */}
                <section id="recurring" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <Repeat size={24} />
                    Zlecenia cykliczne
                  </h2>
                  <OrderRecurringSection
                    valueForOneEvent={financialSummary.grossTotal}
                    marginForOneEvent={financialSummary.ownMarginNet}
                  />
                </section>

                {/* Sekcja finansowa */}
                <section id="financial" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <DollarSign size={24} />
                    Podsumowanie finansowe
                  </h2>
                  <OrderFinancialSection
                    order={formData}
                    equipmentItems={equipmentItems}
                    productionItems={allProductionItems}
                    stages={stages}
                    onChange={handleOrderChange}
                    onEquipmentMarginPatch={patchEquipmentMargin}
                    onProductionMarginPatch={patchProductionMargin}
                  />
                </section>

                {/* Sekcja Dokumenty */}
                <section id="documents" className="scroll-mt-24 mb-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3">
                    <FileText size={24} />
                    Dokumenty
                  </h2>
                  {documentNavPath ? (
                    <p className="mb-2 text-xs text-muted-foreground">Zapisuję zlecenie przed otwarciem dokumentu…</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!id || !!documentNavPath || updateOrderMutation.isPending}
                      title={!id ? 'Najpierw utwórz zlecenie' : documentNavPath ? 'Zapisuję…' : 'Otwórz ofertę'}
                      onClick={() => id && void saveAndNavigateToDocument(`/orders/${id}/offer`)}
                      className="px-3 py-2 text-sm border-2 border-primary text-primary rounded font-medium hover:bg-primary/10 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText size={18} />
                      Oferta
                    </button>
                    <button
                      type="button"
                      disabled={!id || !!documentNavPath || updateOrderMutation.isPending}
                      title={!id ? 'Najpierw utwórz zlecenie' : documentNavPath ? 'Zapisuję…' : 'Otwórz proposal'}
                      onClick={() => id && void saveAndNavigateToDocument(`/orders/${id}/proposal`)}
                      className="px-3 py-2 text-sm border-2 border-primary text-primary rounded font-medium hover:bg-primary/10 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText size={18} />
                      Proposal
                    </button>
                    <button
                      type="button"
                      disabled={!id || !!documentNavPath || updateOrderMutation.isPending}
                      title={!id ? 'Najpierw utwórz zlecenie' : documentNavPath ? 'Zapisuję…' : 'Otwórz magazyn'}
                      onClick={() => id && void saveAndNavigateToDocument(`/orders/${id}/warehouse`)}
                      className="px-3 py-2 text-sm border-2 border-primary text-primary rounded font-medium hover:bg-primary/10 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText size={18} />
                      Magazyn załadunek
                    </button>
                    <button type="button" disabled className="px-3 py-2 text-sm border border-border rounded opacity-60 cursor-not-allowed flex items-center gap-2" title="W przygotowaniu">
                      <FileText size={18} />
                      Brief techniczny
                      <span className="text-xs text-muted-foreground">(w przygotowaniu)</span>
                    </button>
                    <button
                      type="button"
                      disabled={!id || !!documentNavPath || updateOrderMutation.isPending}
                      title={
                        !id
                          ? 'Najpierw utwórz zlecenie'
                          : documentNavPath?.includes('/stage-plan')
                            ? 'Zapisuję…'
                            : 'Zapisz (jeśli trzeba) i otwórz plan sceny'
                      }
                      onClick={() => id && void saveAndNavigateToDocument(`/orders/${id}/stage-plan`)}
                      className="px-3 py-2 text-sm border-2 border-primary text-primary rounded font-medium hover:bg-primary/10 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <LayoutGrid size={18} />
                      {documentNavPath?.includes('/stage-plan') ? 'Zapisuję…' : 'Plan sceny'}
                    </button>
                    <button
                      type="button"
                      disabled={!id || !!documentNavPath || updateOrderMutation.isPending}
                      title={
                        !id
                          ? 'Najpierw utwórz zlecenie'
                          : documentNavPath?.includes('/led-plan')
                            ? 'Zapisuję…'
                            : 'Zapisz (jeśli trzeba) i otwórz plan LED'
                      }
                      onClick={() => id && void saveAndNavigateToDocument(`/orders/${id}/led-plan`)}
                      className="px-3 py-2 text-sm border-2 border-primary text-primary rounded font-medium hover:bg-primary/10 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Monitor size={18} />
                      {documentNavPath?.includes('/led-plan') ? 'Zapisuję…' : 'Plan LED'}
                    </button>
                  </div>
                </section>

                {/* Przyciski akcji */}
                <div className="pt-4 border-t border-border flex justify-between items-center">
                  <button
                    type="button"
                    onClick={() => tryNavigateAway('/orders')}
                    className="px-3 py-1.5 text-sm border border-border rounded hover:bg-surface-2 transition-colors"
                  >
                    Anuluj
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                    disabled={isSaving}
                      className="px-3 py-1.5 text-sm border-2 border-primary text-primary bg-transparent rounded font-medium hover:bg-primary/10 transition-colors flex items-center gap-1.5"
                    >
                      <Save size={18} />
                      {isEditing ? 'Zapisz zlecenie' : 'Utwórz zlecenie'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      <StagePlatformsOrderModal
        open={stageModal !== null}
        orderId={isEditing ? id : null}
        offerBlockId={stageModal?.offerBlockId ?? null}
        sceneId={stageModal?.sceneId ?? null}
        orderLabel={
          [
            stageOrderLabel,
            stageModal?.offerBlockId && stageModal.blockTitle ? stageModal.blockTitle : null,
            stageModal?.sceneName ?? null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined
        }
        initialPlan={stageModalInitialPlan}
        orderLinesLinked={stageModalLinkedToOrder}
        onClose={() => setStageModal(null)}
        onSavePlan={handleSaveStagePlan}
        onApply={handleApplyStagePlan}
      />

      <LedScreensOrderModal
        open={ledModal !== null}
        orderId={isEditing ? id : null}
        offerBlockId={ledModal?.offerBlockId ?? null}
        entryId={ledModal?.entryId ?? ''}
        entryName={ledModal?.entryName ?? 'Ekran'}
        initialProject={ledModalInitialProject}
        orderLabel={
          ledModal?.offerBlockId && ledModal.blockTitle
            ? `${stageOrderLabel ?? 'Zlecenie'} · ${ledModal.blockTitle}`
            : stageOrderLabel
        }
        onClose={() => setLedModal(null)}
        onApply={handleApplyLedScreen}
      />

      <ConfirmationModal
        isOpen={unsavedModalOpen}
        title="Niezapisane zmiany"
        message={UNSAVED_LEAVE_MSG}
        confirmLabel="Tak, porzuć"
        cancelLabel="Nie, zostań"
        onClose={() => {
          if (pendingNav?.kind === 'blocker') blocker.reset?.();
          setPendingNav(null);
          setUnsavedModalOpen(false);
        }}
        onConfirm={() => {
          const next = pendingNav;
          setPendingNav(null);
          setUnsavedModalOpen(false);
          // Unikamy click-through w momencie zmiany trasy.
          setTimeout(() => {
            if (!next) return;
            if (next.kind === 'path') navigate(next.to);
            if (next.kind === 'blocker') blocker.proceed?.();
          }, 0);
        }}
      />
    </FormProvider>
  );
}
