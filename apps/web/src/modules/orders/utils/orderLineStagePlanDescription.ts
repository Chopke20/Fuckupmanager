import {
  ORDER_LINE_DESCRIPTION_MAX_LENGTH,
  clientFacingStagePlanEquipmentDescription,
  replaceStagePlanEquipmentDescriptionHumanPart,
  stagePlanEquipmentDescriptionSyncPrefix,
} from '@lama-stage/shared-types'

/** Widoczny opis pozycji: bez `[plan sceny]` / `#id`. */
export function orderLineDescriptionDisplayValue(
  description: string | null | undefined
): string {
  return clientFacingStagePlanEquipmentDescription(description)
}

/**
 * Z edycji w UI składa z powrotem opis do zapisu (marker + #id zostają w danych).
 */
export function orderLineDescriptionFromDisplayEdit(
  currentStored: string | null | undefined,
  displayEdit: string
): string {
  return replaceStagePlanEquipmentDescriptionHumanPart(currentStored, displayEdit)
}

/** maxLength pola widocznego — odejmuje prefiks sync, żeby cały opis zmieścił się w limicie. */
export function orderLineDescriptionDisplayMaxLength(
  description: string | null | undefined,
  maxLength: number = ORDER_LINE_DESCRIPTION_MAX_LENGTH
): number {
  const prefix = stagePlanEquipmentDescriptionSyncPrefix(description)
  if (!prefix) return maxLength
  return Math.max(1, maxLength - prefix.length)
}
