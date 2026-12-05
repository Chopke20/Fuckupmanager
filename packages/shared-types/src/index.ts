// Re-export all schemas and types
export * from './schemas/common.schema';
export * from './schemas/client.schema';
export * from './schemas/equipment.schema';
export * from './schemas/order.schema';
export * from './schemas/order-document.schema';
export * from './schemas/shared-offer.schema';
export * from './schemas/auth.schema';
export * from './schemas/user.schema';
export * from './schemas/permission.schema';
export * from './schemas/audit.schema';
export * from './schemas/transport.schema';
export * from './schemas/issuer-profile.schema';
export * from './schemas/nip-lookup.schema';
export * from './schemas/app-settings.schema';
export * from './schemas/stage-plan-role-map.schema';

// Explicitly re-export commonly used schemas
export { CreateClientSchema, UpdateClientSchema, ClientSchema } from './schemas/client.schema';
export {
  CreateOrderSchema,
  UpdateOrderSchema,
  OrderSchema,
  UpdateOrderOfferBlockItemSchema,
} from './schemas/order.schema';
export { CreateEquipmentSchema, UpdateEquipmentSchema, EquipmentSchema } from './schemas/equipment.schema';
export {
  LoginRequestSchema,
  ForgotPasswordRequestSchema,
  ResetPasswordRequestSchema,
  AcceptInviteRequestSchema,
  CreateInvitationRequestSchema,
  PublicCompanySchema,
  UserRoleSchema,
} from './schemas/auth.schema';
export {
  UserPublicSchema,
  InvitationSchema,
  UpdateMyPreferencesSchema,
} from './schemas/user.schema';
export type { UpdateMyPreferences } from './schemas/user.schema';
export { AppSettingsSchema, AppSettingsPublicSchema, UpdateAppSettingsSchema } from './schemas/app-settings.schema';
export {
  PermissionSchema,
  RoleDefinitionSchema,
  CreateRoleDefinitionSchema,
  UpdateRoleDefinitionSchema,
} from './schemas/permission.schema';
export { AuditLogSchema } from './schemas/audit.schema';

// Utility functions for orders
export { calculateOrderNetValue, formatOrderNetValue } from './utils/orderCalculations';
export { formatOrderReference, buildDocumentNumber } from './utils/orderReferenceFormat';
export {
  ORDER_LINE_DESCRIPTION_MAX_LENGTH,
  ORDER_LINE_DESCRIPTION_PDF_MAX_LENGTH,
  clampOrderLineDescription,
  normalizeOrderLineDescriptionForSave,
  truncateOrderLineDescriptionForPdf,
} from './constants/orderLineDescription';
export {
  ORDER_OFFER_BLOCK_TITLE_MAX_LENGTH,
  clampOrderOfferBlockTitle,
} from './constants/orderOfferBlock';
export { validateOrderOfferBlocksForSave } from './utils/orderOfferBlockValidation';
export {
  computeProposalEquipmentNet,
  computeProposalProductionNet,
  applyGlobalDiscountAndVat,
  proposalOptionKey,
} from './utils/proposalFinance';
export { groupProposalScope } from './utils/proposalScope';
export type {
  ProposalScopeBlock,
  ProposalScopeEquipmentLine,
  ProposalScopeProductionLine,
  ProposalScopeEquipmentDetail,
  ProposalScopeProductionDetail,
  ProposalScopeGroup,
} from './utils/proposalScope';
export {
  PROPOSAL_CONCEPT_CATEGORIES,
  detectProposalConceptCategory,
  generateProposalConceptFacts,
  generateProposalConceptBenefit,
  suggestProposalConcept,
} from './utils/proposalConcept';
export type { ProposalConceptCategory } from './utils/proposalConcept';
export {
  STAGE_TOL_M,
  STAGE_GAP_WARN_M,
  analyzeStageLayout,
  computeSharedEdgeMeters,
  computeStagePerimeterClamps,
  computeStageAreaM2,
  computeStageBounds,
  computeStageJunctions,
  computeStageOutline,
  findEdgeCovering,
  intervalsLength,
  subtractIntervals,
  round2,
  roundM,
} from './utils/stagePlatformGeometry';
export type {
  StageRect,
  StageEdge,
  StageEdgeSide,
  StageLayoutIssues,
} from './utils/stagePlatformGeometry';
export {
  STAGE_PLAN_LINE_MARKER,
  STAGE_PLAN_VERSION,
  STAGE_PLAN_MIN_CUSTOM_M,
  STAGE_PLAN_MAX_CUSTOM_M,
  STAGE_LEG_HEIGHTS_CM,
  STAGE_GRID_STEPS_M,
  STAGE_DEFAULT_GRID_STEP_M,
  STAGE_MAGNET_M,
  STAGE_MAX_SPAN_M,
  STAGE_MAX_DECKS,
  STAGE_DEFAULT_STAIR_WIDTH_M,
  STAGE_MIN_STAIR_WIDTH_M,
  STAGE_MAX_STAIR_WIDTH_M,
  STAGE_STEP_RISE_CM,
  STAGE_STEP_TREAD_M,
  STAGE_ACCESSORY_MIN_CM,
  STAGE_EDGE_SIDES,
  resolveStageBomCatalogKey,
  STAGE_PLAN_CATALOG_KEY_LABELS,
  STAGE_PLAN_ROLE_CONFIG_KEYS,
  stagePlanRoleFamily,
  stagePlanRoleLookupKeys,
  buildStagePlan,
  clampStageDeckSizeM,
  createCustomStageDeck,
  createDefaultStagePlan,
  createStageDeck,
  createStageStair,
  customDeckCatalogKey,
  clampStairWidth,
  deckHasCustomHeight,
  deckHeightCm,
  deckKindLabel,
  deckPlanHeightLabel,
  deckPlanLabel,
  edgeFaceHeightCm,
  edgeSelection,
  edgeSelectionLabel,
  edgeSideLabel,
  emptyStagePlanInput,
  fillRectWithDecks,
  isEdgeSelected,
  isStagePlan,
  migrateLegacyStagePlan,
  normalizeStageDeck,
  normalizeStageLegHeightCm,
  parseStagePlanJson,
  rotateStageDeck,
  selectedEdges,
  serializeStagePlan,
  snapToStep,
  stageStairDepthM,
  stageStairSteps,
  stairAttachedHeightCm,
  stairIsAttached,
  toggleEdgeInSelection,
  toggleSideInSelection,
  formatMeters,
  claddingMaterialLabel,
  floorMaterialLabel,
} from './utils/stagePlatformPlan';
export type {
  StageDeckKind,
  StageCladdingMaterial,
  StageFloorMaterial,
  StageBomUnit,
  StageDeck,
  StageStair,
  StageEdgeSelection,
  StageBomLine,
  StagePlanInput,
  StagePlan,
  StagePlanRoleConfigKey,
} from './utils/stagePlatformPlan';
export {
  STAGE_PALETTES,
  STAGE_RAILING_OFFSET_M,
  STAGE_LEG_INSET_M,
  renderStagePlanSvg,
  stageGridLines,
  stageLegDots,
  stagePlanLegend,
  stagePlanViewport,
  stageRailingSegments,
  stageStairShape,
} from './utils/stagePlatformRender';
export type {
  StagePlanTheme,
  StagePalette,
  StageViewport,
  StageStairShape,
} from './utils/stagePlatformRender';
export {
  indexStagePlanRoleMaps,
  resolveStagePlanOrderLines,
  stagePlanApplyBlockingIssues,
} from './utils/stagePlanRoleMaps'
export type {
  StagePlanRoleMapEntry,
  ResolvedStageOrderLine,
  StagePlanApplyIssue,
} from './utils/stagePlanRoleMaps'
export {
  STAGE_PLAN_SET_KIND,
  STAGE_PLAN_SET_VERSION,
  STAGE_PLAN_SCENE_ID_PREFIX,
  addStagePlanScene,
  createEmptyStagePlanSet,
  createStagePlanScene,
  defaultSceneName,
  duplicateStagePlanScene,
  findStagePlanScene,
  clientFacingStagePlanEquipmentDescription,
  formatStagePlanEquipmentDescription,
  isPrimaryStagePlanScene,
  isStagePlanSet,
  parseStagePlanSceneIdFromDescription,
  parseStagePlanSetJson,
  removeStagePlanScene,
  renameStagePlanScene,
  replaceStagePlanEquipmentDescriptionHumanPart,
  serializeStagePlanSet,
  stagePlanEquipmentDescriptionSyncPrefix,
  stagePlanSceneSummary,
  upsertStagePlanScene,
} from './utils/stagePlatformPlanSet'
export type { StagePlanScene, StagePlanSet } from './utils/stagePlatformPlanSet'

export {
  LED_ASPECT_PRESETS,
  LED_CABINET_CUSTOM_PRESET_ID,
  LED_CABINET_PRESETS,
  LED_PIXEL_MAP_MAX_EDGE,
  cabinetPixels,
  calculateLedScreen,
  calculateScreenFromSpec,
  createDefaultLedScreen,
  emptyLedScreenProject,
  formatAspectLabel,
  formatMm,
  formatPx,
  matchCabinetPresetId,
  metersToCabinetGrid,
  newLedScreenId,
  otherSideFromAspect,
  parseAspectRatio,
  parseLedScreenProjectJson,
  screenToInput,
  serializeLedScreenProject,
  snapCabinetsToMm,
} from './utils/ledScreen'
export type {
  LedAspectDeviation,
  LedAspectPreset,
  LedAspectPresetId,
  LedCabinetPreset,
  LedGridSuggestion,
  LedScreenCalcResult,
  LedScreenInput,
  LedScreenProjectPayload,
  LedScreenResult,
  LedScreenSpec,
} from './utils/ledScreen'
export {
  LED_SCREEN_CATALOG_KEY_LABELS,
  LED_SCREEN_ID_PREFIX,
  LED_SCREEN_LINE_MARKER,
  LED_SCREEN_ROLE_CONFIG_KEYS,
  LED_SCREEN_SET_KIND,
  LED_SCREEN_SET_VERSION,
  addLedScreenSetEntry,
  createEmptyLedScreenSet,
  createLedScreenSetEntry,
  defaultLedEntryName,
  duplicateLedScreenSetEntry,
  findLedScreenSetEntry,
  formatLedScreenEquipmentDescription,
  isLedScreenSet,
  ledScreenAreaM2,
  ledScreenBomLines,
  ledScreenCabinetsTotal,
  ledScreenEntrySummary,
  migrateLegacyLedProjectToSet,
  parseLedScreenEntryIdFromDescription,
  parseLedScreenSetJson,
  removeLedScreenSetEntry,
  renameLedScreenSetEntry,
  serializeLedScreenSet,
  summarizeLedScreens,
  upsertLedScreenSetEntry,
} from './utils/ledScreenPlanSet'
export type {
  LedScreenRoleConfigKey,
  LedScreenSet,
  LedScreenSetEntry,
} from './utils/ledScreenPlanSet'
export { renderLedScreenSvg } from './utils/ledScreenRender'
export type { LedPlanTheme } from './utils/ledScreenRender'
