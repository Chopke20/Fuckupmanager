import { describe, expect, it } from 'vitest'
import {
  ORDER_LINE_DESCRIPTION_MAX_LENGTH,
  STAGE_PLAN_LINE_MARKER,
  formatStagePlanEquipmentDescription,
} from '@lama-stage/shared-types'
import {
  orderLineDescriptionDisplayMaxLength,
  orderLineDescriptionDisplayValue,
  orderLineDescriptionFromDisplayEdit,
} from './orderLineStagePlanDescription'

describe('orderLineStagePlanDescription', () => {
  const stored = formatStagePlanEquipmentDescription({
    sceneId: 'scmxarrp951b3gk',
    sceneName: 'Scena 1',
    widthM: 6,
    depthM: 3,
    legHeightCm: 40,
    exactSuffix: ' · 18 m²',
  })

  it('pokazuje nazwę, wymiar, nogi i m² bez markera i #id', () => {
    expect(orderLineDescriptionDisplayValue(stored)).toBe(
      'Scena 1 · 6×3 m, nogi 40 cm · 18 m²'
    )
    expect(orderLineDescriptionDisplayValue(stored)).not.toContain(STAGE_PLAN_LINE_MARKER)
    expect(orderLineDescriptionDisplayValue(stored)).not.toContain('#scmxarrp951b3gk')
  })

  it('przy edycji zachowuje sync prefix w danych', () => {
    const next = orderLineDescriptionFromDisplayEdit(
      stored,
      'Scena 1 · 6×3 m, nogi 40 cm'
    )
    expect(next.startsWith(STAGE_PLAN_LINE_MARKER)).toBe(true)
    expect(next).toContain('#scmxarrp951b3gk')
    expect(orderLineDescriptionDisplayValue(next)).toBe('Scena 1 · 6×3 m, nogi 40 cm')
  })

  it('maxLength widocznego pola uwzględnia prefiks', () => {
    const max = orderLineDescriptionDisplayMaxLength(stored)
    expect(max).toBeLessThan(ORDER_LINE_DESCRIPTION_MAX_LENGTH)
    expect(orderLineDescriptionDisplayMaxLength('zwykły opis')).toBe(
      ORDER_LINE_DESCRIPTION_MAX_LENGTH
    )
  })
})
