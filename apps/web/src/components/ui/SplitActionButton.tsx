import { useEffect, useId, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'

export type SplitActionItem = {
  id: string
  label: ReactNode
  onSelect: () => void
  disabled?: boolean
  title?: string
}

export type SplitActionButtonProps = {
  /** Etykieta głównej akcji (lewa część). */
  label: ReactNode
  onPrimaryClick: () => void
  /** Dodatkowe warianty — lista jest rozszerzalna; dorzucaj kolejne obiekty do `items`. */
  items: SplitActionItem[]
  disabled?: boolean
  primaryTitle?: string
  menuTriggerTitle?: string
  icon?: ReactNode
  className?: string
  /** Wyrównanie panelu menu względem bloku przycisku (domyślnie prawo — typowe w pasku akcji). */
  menuAlign?: 'left' | 'right'
}

/**
 * Przycisk główny + „+” z listą wariantów.
 * Otwarte menu styka się z przyciskiem (wspólna ramka primary) — nie pływający popover.
 */
export function SplitActionButton({
  label,
  onPrimaryClick,
  items,
  disabled = false,
  primaryTitle,
  menuTriggerTitle = 'Więcej wariantów',
  icon,
  className = '',
  menuAlign = 'right',
}: SplitActionButtonProps) {
  const [open, setOpen] = useState(false)
  const rootAttr = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (target.closest(`[data-split-action-root="${rootAttr}"]`)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, rootAttr])

  const hasItems = items.length > 0

  return (
    <div
      className={`relative inline-flex ${className}`.trim()}
      data-split-action-root={rootAttr}
    >
      <div
        className={
          open
            ? 'flex rounded-t border-2 border-b-0 border-primary bg-background'
            : 'flex'
        }
      >
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            onPrimaryClick()
          }}
          disabled={disabled}
          title={primaryTitle}
          className={
            open
              ? 'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50'
              : 'flex items-center gap-1.5 rounded-l border-2 border-r-0 border-primary px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50'
          }
        >
          {icon}
          {label}
        </button>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          disabled={disabled || !hasItems}
          aria-expanded={open}
          aria-haspopup="menu"
          title={menuTriggerTitle}
          className={
            open
              ? 'flex items-center border-l border-primary/50 px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50'
              : 'flex items-center rounded-r border-2 border-primary px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50'
          }
        >
          <Plus size={16} aria-hidden />
        </button>
      </div>

      {open && hasItems ? (
        <div
          role="menu"
          className={[
            // top-full + -mt-[2px]: panel styka się z przyciskiem, boki ramki się zlewają
            'absolute top-full z-30 -mt-[2px] min-w-full whitespace-nowrap rounded-b border-2 border-primary bg-background',
            menuAlign === 'right' ? 'right-0' : 'left-0',
          ].join(' ')}
        >
          <div className="border-t border-primary/40 py-0.5">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
                className="w-full px-3 py-2 text-left text-sm hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
