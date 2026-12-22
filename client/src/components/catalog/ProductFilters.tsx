import { t } from '../../language'
import { useMemo, useState } from 'react'
import { descriptionFilters } from './descriptionFilters'
import './ProductFilters.css'

export type Product = {
  id: number
  name: string
  description: string
  priceCents: number
  stock: number
  imageUrl: string | null
  categoryId: number
  createdAt: string
  updatedAt: string
}

export type ProductFilter = (item: Product) => boolean

type Props = {
  slug: string
  items: Product[]
  onApply: (filter: ProductFilter | null) => void
}

function range(values: number[]) {
  return { min: Math.min(...values), max: Math.max(...values) }
}

function buildFilter(form: FormData, groups: ReturnType<typeof descriptionFilters>): ProductFilter {
  const text = (field: string) => String(form.get(field) ?? '').trim().toLowerCase()
  const priceFrom = Math.round(Number(text('priceFrom')) * 100)
  const priceTo = text('priceTo') ? Math.round(Number(text('priceTo')) * 100) : Infinity
  const selected = groups.map(({ group, options }) => {
    const checked = form.getAll(group)
    return options.filter(([label]) => checked.includes(label))
  }).filter(options => options.length > 0)

  return item =>
    item.priceCents >= priceFrom && item.priceCents <= priceTo &&
    (!form.has('available') || item.stock > 0) &&
    selected.every(options => options.some(([, pattern]) => pattern.test(item.description)))
}

export function ProductFilters({ slug, items, onApply }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [appliedCount, setAppliedCount] = useState(0)
  const [error, setError] = useState('')
  const groups = useMemo(() => descriptionFilters(slug, items.map(item => item.description)), [slug, items])
  const prices = range(items.map(item => item.priceCents / 100))

  function apply(form: FormData) {
    const reversed = (field: string) => form.get(field + 'To') &&
      Number(form.get(field + 'From')) > Number(form.get(field + 'To'))
    if (reversed('price')) {
      setError(t('The minimum price must be less than or equal to the maximum price.'))
      return
    }
    const count = Array.from(form.values()).filter(value => String(value).trim()).length
    setError('')
    setAppliedCount(count)
    setExpanded(false)
    onApply(count ? buildFilter(form, groups) : null)
  }

  return (
    <aside className="filters" aria-label={t("Product filters")}>
      <button className="filterToggle" aria-expanded={expanded} aria-controls="filterForm"
        onClick={() => setExpanded(!expanded)}>
        {t("Filters")} {appliedCount > 0 && <b>{appliedCount}</b>}
      </button>
      <form id="filterForm" onSubmit={event => {
        event.preventDefault()
        apply(new FormData(event.currentTarget))
      }} onReset={() => apply(new FormData())}>
        <div className="filterHeading">{t("Filters")} {appliedCount > 0 && <b>{appliedCount}</b>}</div>
        <fieldset>
          <legend>{t("Price, $")}</legend>
          <div className="filterRange">
            <label>{t("Min")}<input type="number" name="priceFrom" min="0" step="0.01" inputMode="decimal" placeholder={String(prices.min)}/></label>
            <label>{t("Max")}<input type="number" name="priceTo" min="0" step="0.01" inputMode="decimal" placeholder={String(prices.max)}/></label>
          </div>
          <label><input type="checkbox" name="available"/>{t("In stock only")}</label>
        </fieldset>
        {groups.map(({ group, options }, index) => (
          <details key={group} open={index < 2}>
            <summary>{t(group)}</summary>
            {options.map(([label, pattern]) => (
              <label key={label}>
                <input type="checkbox" name={group} value={label}/>{t(label)}
                <small>{items.filter(item => pattern.test(item.description)).length}</small>
              </label>
            ))}
          </details>
        ))}
        <div className="filterActions">
          {error && <p role="alert">{error}</p>}
          <button className="primary">{t("Apply")}</button>
          <button type="reset">{t("Reset")}</button>
        </div>
      </form>
    </aside>
  )
}
