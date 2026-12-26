import { chooseLanguage, language, t } from '../../language'
import { catalogUk } from '../../../../shared/catalog-uk'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { Banners } from '../home/Banners'
import { ProductFilters, type Product, type ProductFilter } from '../catalog/ProductFilters'
import { CustomerCheckout } from '../checkout/CustomerCheckout'
import { CustomerAccount } from '../account/CustomerAccount'
import { paymentReturnRef, type User } from '../../customerApi'

import { CategoryTree } from '../catalog/CategoryTree'
import { categoryLabel, categoryPath, indexCategories, type Category, type CategoryIndex } from '../catalog/categories'

function displayName(product: Product, locale = language) {
  return locale === 'uk' ? catalogUk[product.name]?.[0] ?? product.name : product.name
}

const catalogThumbnail = /^https:\/\/cdn\.dummyjson\.com\/product-images\/([a-z0-9-]+)\/([a-z0-9][a-z0-9&.'-]*)\/thumbnail\.webp$/

function ProductImage({ src, className, loading }: { src: string | null; className?: string; loading?: 'lazy' }) {
  const local = src?.replace(catalogThumbnail, '/products/$1/$2.webp')
  return <img className={className} src={local} loading={loading} alt="" onError={event => {
    // A newly imported product may not have a bundled thumbnail yet.
    if (src && event.currentTarget.getAttribute('src') !== src) event.currentTarget.src = src
  }}/>
}

function stockStatus(stock: number) {
  if (stock <= 0) return t('Out of stock')
  if (stock <= 25) return t('Almost sold out')
  return t('In stock')
}

type Page = { items: Product[]; total: number }
type CatalogView = {
  categories: Category[]
  featured: Product[]
  catalog: Page | null
  suggestions: Page | null
  item: Product | null
}
type Line = { product: Product; quantity: number }
// Keep cart data in this tab only while Google navigates away. A return
// marker is only a UI hint. The account is always restored from /me.
const cartKey = 'catix-google-cart'
function googleCart(): Line[] {
  if (!/^#google=(success|failed|taken)$/.test(location.hash)) return []
  try {
    const saved = JSON.parse(sessionStorage.getItem(cartKey) ?? 'null')
    if (saved?.until > Date.now() && Array.isArray(saved.lines)) {
      return saved.lines.filter((line: Line) => Number.isInteger(line?.product?.id) &&
        typeof line.product.name === 'string' && Number.isInteger(line.quantity) && line.quantity > 0)
    }
  } catch { /* Storage may be blocked. */ }
  return []
}

const money = (cents: number) => (cents / 100).toLocaleString(language, { style: 'currency', currency: 'USD' })
function buildShowcase(products: Product[], index: CategoryIndex) {
  const sections = new Map<number, Product[]>()
  for (const product of products) {
    const path = categoryPath(index, product.categoryId)
    const root = path[0]
    if (!root) continue
    const group = sections.get(root.id)
    if (group) group.push(product)
    else sections.set(root.id, [product])
  }

  // Take one product from each top-level section before repeating a section.
  const items: Product[] = []
  const groups = Array.from(sections.values())
  for (let row = 0; row < Math.max(0, ...groups.map(group => group.length)); row++) {
    for (const group of groups) {
      if (group[row]) items.push(group[row])
    }
  }
  const shortcuts = (index.children.get(null) ?? []).flatMap(category => {
    const products = sections.get(category.id)
    if (!products) return []
    return [{ category, image: products.find(product => product.imageUrl)?.imageUrl }]
  })
  return { items, shortcuts }
}

function Skeleton({ count = 4 }: { count?: number }) {
  return <div role="status" aria-label={t("Loading products")} className="tiles">{Array.from({ length: count }, (_, i) =>
    <div key={i} className="tile skeleton"><i/><b/><b/></div>)}</div>
}

const catalogRefreshMs = 10_000

function useCatalogView(selection: number | null | 'home', page: number, search: string, suggest: string, detail: number | null) {
  const [result, setResult] = useState<{ listQuery: string; suggest: string; detail: number | null; data: CatalogView }>()
  const [failedPath, setFailedPath] = useState<string>()
  const [attempt, retry] = useState(0)
  const params = new URLSearchParams()
  if (selection !== 'home') {
    const leaf = typeof selection === 'number' && result && !result.data.categories.some(c => c.parentId === selection)
    params.set('page', leaf ? '1' : String(page))
    if (selection !== null) params.set('categoryId', String(selection))
    if (search && !leaf) params.set('search', search)
  }
  const listQuery = params.toString()
  if (suggest) params.set('suggest', suggest)
  if (detail !== null) params.set('detail', String(detail))
  const path = '/api/products/view' + (params.size ? '?' + params : '')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let loading = false
    async function refresh() {
      if (signal.aborted || loading) return
      loading = true
      try {
        const response = await fetch(path, { signal, cache: 'no-store' })
        if (!response.ok) throw new Error(String(response.status))
        const data: CatalogView = await response.json()
        if (!signal.aborted) {
          setResult({ listQuery, suggest, detail, data })
          setFailedPath(undefined)
        }
      } catch {
        if (!signal.aborted) setFailedPath(path)
      } finally {
        loading = false
      }
    }
    queueMicrotask(refresh)
    const timer = window.setInterval(refresh, catalogRefreshMs)
    return () => {
      window.clearInterval(timer)
      controller.abort()
    }
  }, [path, listQuery, suggest, detail, attempt])

  return {
    categories: result?.data.categories,
    featured: result?.data.featured,
    catalog: result?.listQuery === listQuery ? result.data.catalog : undefined,
    suggestions: result?.suggest === suggest ? result.data.suggestions : undefined,
    item: result?.detail === detail ? result.data.item : undefined,
    failed: failedPath === path,
    reload: () => { setFailedPath(undefined); retry(n => n + 1) },
  }
}

function App() {
  const [locale, setLocale] = useState(language)
  const [selection, setSelection] = useState<number | null | 'home'>('home')
  const [query, search] = useState('')
  const [draft, type] = useState('')
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [suggestionQuery, setSuggestionQuery] = useState('')
  const [page, paginate] = useState(1)
  const [filter, setFilter] = useState<ProductFilter | null>(null)
  const [priceOrder, setPriceOrder] = useState('asc')
  const [lines, cart] = useState<Line[]>(googleCart)
  const [user, setUser] = useState<User | null>(null)
  const [expired, setExpired] = useState(false)
  const updateUser = useCallback((next: User | null) => {
    setExpired(false)
    setUser(next)
  }, [])
  const expireSession = useCallback(() => {
    setExpired(true)
    setUser(null)
  }, [])
  const [authOpen, setAuthOpen] = useState(() => /^#google=(failed|taken)$/.test(location.hash))
  const [detail, open] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const cartDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!authOpen) return
    function saveCart() {
      try {
        sessionStorage.setItem(cartKey, JSON.stringify({ lines, until: Date.now() + 15 * 60_000 }))
      } catch { /* Sign-in still works if storage is blocked. */ }
    }
    window.addEventListener('pagehide', saveCart)
    return () => window.removeEventListener('pagehide', saveCart)
  }, [authOpen, lines])
  useEffect(() => {
    if (/^#google=(success|failed|taken)$/.test(location.hash)) {
      try { sessionStorage.removeItem(cartKey) } catch { /* Storage may be blocked. */ }
      if (location.hash === '#google=success') {
        history.replaceState(history.state, '', location.pathname + location.search)
        if (lines.length) cartDialog.current?.showModal()
      }
    }
  }, [lines])
  const [paymentReturn, setPaymentReturn] = useState(() => !!paymentReturnRef())
  useEffect(() => {
    if (paymentReturn) cartDialog.current?.showModal()
  }, [paymentReturn])
  const home = selection === 'home'
  const selectedId = home ? null : selection
  const limit = 16
  const suggest = suggestionsOpen && suggestionQuery === draft.trim() ? suggestionQuery : ''
  const view = useCatalogView(selection, page, query, suggest, detail)
  const { categories, featured, catalog, suggestions, item } = view
  const index = useMemo(() => indexCategories(categories ?? []), [categories])
  const path = categoryPath(index, selectedId)
  const current = path.at(-1)
  const matchingCategories = draft.trim() ? (categories ?? []).filter(category =>
    categoryLabel(category).toLocaleLowerCase().includes(draft.trim().toLocaleLowerCase())
  ).slice(0, 5) : []
  useEffect(() => {
    const timer = window.setTimeout(() => setSuggestionQuery(draft.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [draft])
  const leaf = current && !index.children.has(current.id) ? current : undefined
  const showcase = useMemo(() => buildShowcase(featured ?? [], index), [featured, index])
  const suggestedCategories = new Map<number, Product>()
  for (const product of showcase.items) {
    if (product.categoryId !== selectedId && !suggestedCategories.has(product.categoryId)) {
      suggestedCategories.set(product.categoryId, product)
    }
  }
  const results = useMemo(() => {
    if (!leaf || !catalog) return catalog
    const term = query.toLowerCase()
    const matches = catalog.items.filter(item =>
      (item.name.toLowerCase().includes(term) || displayName(item, locale).toLowerCase().includes(term)) && (!filter || filter(item)))
    matches.sort((a, b) => priceOrder === 'asc' ? a.priceCents - b.priceCents : b.priceCents - a.priceCents)
    return { items: matches.slice((page - 1) * limit, page * limit), total: matches.length }
  }, [leaf, catalog, query, filter, priceOrder, page, locale])
  if (results) {
    const lastPage = Math.max(1, Math.ceil(results.total / limit))
    if (page > lastPage) paginate(lastPage)
  }
  const data = home
    ? (featured && { items: showcase.items, total: showcase.items.length })
    : results
  const detailError = item === null || (!item && view.failed)
  useEffect(() => {
    if (detail !== null) dialog.current?.showModal()
  }, [detail])

  function switchLanguage(next: 'uk' | 'en') {
    chooseLanguage(next)
    setLocale(next)
  }

  function select(value: number | null | 'home') {
    if (value !== selection) setFilter(null)
    setSelection(value)
    paginate(1)
    if (value === 'home') {
      search('')
      type('')
    }
    window.scrollTo(0, 0)
  }

  function selectCategory(category: Category) {
    search('')
    type('')
    setSuggestionsOpen(false)
    select(category.id)
  }

  function add(p: Product, amount = 1) {
    cart(current => {
      const quantity = Math.min(p.stock, Math.max(0, (current.find(l => l.product.id === p.id)?.quantity ?? 0) + amount))
      if (!quantity) return current.filter(l => l.product.id !== p.id)
      if (!current.some(l => l.product.id === p.id)) return [...current, { product: p, quantity }]
      return current.map(l => l.product.id === p.id ? { product: p, quantity } : l)
    })
  }

  async function addFromPreview(product: Product) {
    const preview = dialog.current
    if (!preview?.open || preview.classList.contains('closing')) return
    add(product)
    preview.classList.add('closing')
    await Promise.allSettled(preview.getAnimations().map(animation => animation.finished))
    preview.close()
  }

  const atStockLimit = item && (lines.find(line => line.product.id === item.id)?.quantity ?? 0) >= item.stock

  function tile(p: Product) {
    return <article className="tile" key={p.id}><button className="product" onClick={() => open(p.id)}>
      {p.imageUrl && <ProductImage src={p.imageUrl} loading="lazy"/>}<strong>{displayName(p)}</strong></button>
      <div className="price"><b>{money(p.priceCents)}</b><button disabled={!p.stock} aria-label={t('Add to cart: ') + displayName(p)} onClick={() => add(p)}>＋</button></div></article>
  }
  const count = lines.reduce((n,l) => n + l.quantity, 0)
  const previousCount = useRef(count)
  const cartButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const increased = count > previousCount.current
    previousCount.current = count
    if (!increased || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const pulse = cartButton.current?.animate([
      { transform: 'scale(1)', easing: 'ease-out' },
      { transform: 'scale(1.1)', offset: 0.4, easing: 'ease-in-out' },
      { transform: 'scale(1)' },
    ], { duration: 340, delay: dialog.current?.open ? 180 : 0 })
    return () => pulse?.cancel()
  }, [count])

  const label = current ? categoryLabel(current) : t('All products')
  return <div className="layout">
    <header>
      <nav aria-label={t("Store navigation")}>
        <button className="brand" aria-label={t("Catix home")} onClick={() => select('home')}>
          <img src="/catix.png" alt=""/>Cat<span>ix</span>
        </button>
        <CategoryTree index={index} path={path} onSelect={select}
          loading={!categories} failed={view.failed && !categories} onRetry={view.reload}/>
        <form className="search" role="search" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false)
        }} onKeyDown={event => {
          if (event.key === 'Escape') setSuggestionsOpen(false)
        }} onSubmit={event => {
          event.preventDefault()
          const category = matchingCategories.find(item =>
            categoryLabel(item).toLocaleLowerCase() === draft.trim().toLocaleLowerCase())
          if (category) {
            selectCategory(category)
            return
          }
          setSuggestionsOpen(false)
          search(draft.trim())
          select(selectedId)
        }}>
          <input aria-label={t("Search products")} maxLength={100} type="search"
            placeholder={current ? t('Search in ') + label : t('Search products')}
            autoComplete="off" aria-expanded={suggestionsOpen && !!draft.trim()}
            aria-controls="search-suggestions"
            value={draft} onFocus={() => setSuggestionsOpen(true)}
            onChange={e => { type(e.target.value); setSuggestionsOpen(true) }}/>
          <button className="searchSubmit" aria-label={t("Search")}/>
          {suggestionsOpen && !!draft.trim() && (matchingCategories.length > 0 || !!suggestions?.items.length) &&
            <div id="search-suggestions" className="searchSuggestions">
              {matchingCategories.length > 0 && <div className="searchGroup">{t('Categories')}</div>}
              {matchingCategories.map(category => <button type="button" className="searchSuggestion" key={'category-' + category.id}
                onClick={() => selectCategory(category)}>
                <span className="suggestionCategoryIcon" aria-hidden="true">▦</span>
                <span>{categoryPath(index, category.id).map(categoryLabel).join(' › ')}</span>
              </button>)}
              {!!suggestions?.items.length && <div className="searchGroup">{t('Products')}</div>}
              {suggestions?.items.map(product => <button type="button" className="searchSuggestion" key={product.id}
                onClick={() => { setSuggestionsOpen(false); open(product.id) }}>
                {product.imageUrl ? <ProductImage src={product.imageUrl}/> : <span className="suggestionImage" aria-hidden="true"/>}
                <span>{displayName(product)}<small>{money(product.priceCents)}</small></span>
              </button>)}
            </div>}
        </form>
        <div className="languageSwitch" role="group" aria-label={t('Language')}>
          <button lang="uk" title="Українська" aria-pressed={locale === 'uk'} onClick={() => switchLanguage('uk')}>УКР</button>
          <button lang="en" title="English" aria-pressed={locale === 'en'} onClick={() => switchLanguage('en')}>EN</button>
        </div>
        <CustomerAccount user={user} onUser={updateUser} open={authOpen} setOpen={setAuthOpen}/>
        <button ref={cartButton} className="cartShortcut" aria-haspopup="dialog" aria-controls="cart" aria-label={t('Cart · ') + count}
          onClick={() => cartDialog.current?.showModal()}>
          <span className="bag" aria-hidden="true"/><span className="cartLabel">{t("Cart")}</span><b>{count}</b>
        </button>
      </nav>
    </header>
    <main>
      {home && <>
        <Banners categories={categories ?? []} onSelect={select}/>
        <div className="quick">
          {showcase.shortcuts.map(({ category, image }) =>
            <button key={category.id} onClick={() => select(category.id)}>
              <span aria-hidden="true">
                {image ? <ProductImage src={image}/> : categoryLabel(category).charAt(0)}
              </span>
              {categoryLabel(category)}
            </button>)}
        </div>
      </>}
      <section className={leaf && catalog?.items.length ? 'shelf withFilters' : 'shelf'}>
        {current && <div className="catalogPath">
          <button onClick={() => select(null)}>{t("All products")}</button>
          {path.map(c => <span key={c.id}>{c.id === current.id ? label :
            <button onClick={() => select(c.id)}>{categoryLabel(c)}</button>}</span>)}
        </div>}
        <div className="shelfHeading">
          <h1>{query ? t('Results for “') + query + '”' : home ? t('Featured products') : label}
            {!home && data && <span className="resultCount">{data.total}</span>}
          </h1>
          {home && <button className="browseAll" onClick={() => select(null)}>{t("All products →")}</button>}
        </div>
        {leaf && catalog && catalog.items.length > 0 &&
          <ProductFilters key={leaf.id} slug={leaf.slug} items={catalog.items} onApply={next => {
            setFilter(() => next)
            paginate(1)
            window.scrollTo(0, 0)
          }}/>}
        <div className="productResults">
          {leaf && !!catalog?.items.length && <label className="priceSort">
            {t("Sort by")}
            <select value={priceOrder} onChange={event => {
              setPriceOrder(event.target.value)
              paginate(1)
            }}>
              <option value="asc">{t("Price: low to high")}</option>
              <option value="desc">{t("Price: high to low")}</option>
            </select>
          </label>}
          {view.failed && !data ? (
            <p role="alert">{t("Could not load the catalog.")} <button onClick={view.reload}>{t("Try again")}</button></p>
          ) : !data ? <Skeleton/> : data.total === 0 ? <p>{t("No products found.")}</p> : (
            <>
              <div className="tiles">{data.items.slice(0, home ? 8 : limit).map(tile)}</div>
              {home && data.items.length > 8 && <>
                <h2>{t("More to explore")}</h2>
                <div className="tiles">{data.items.slice(8).map(tile)}</div>
              </>}
              {!home && data.total > limit && <div className="pages">
                <button disabled={page === 1} onClick={() => { paginate(page - 1); window.scrollTo(0, 0) }}>{t("Previous")}</button>
                {page} / {Math.ceil(data.total / limit)}
                <button disabled={page * limit >= data.total} onClick={() => { paginate(page + 1); window.scrollTo(0, 0) }}>{t("Next")}</button>
              </div>}
            </>
          )}
        </div>
      </section>
      {suggestedCategories.size > 0 && <section className="suggestions">
        <h2>{t("More categories")}</h2>
        {Array.from(suggestedCategories.values()).slice(0, 5).map(p => {
          const category = index.byId.get(p.categoryId)
          return category && <button className="suggest" key={category.id} onClick={() => select(category.id)}>
            <ProductImage src={p.imageUrl} loading="lazy"/>{categoryLabel(category)}<span>→</span>
          </button>
        })}
      </section>}
    </main>
    <dialog ref={cartDialog} id="cart" aria-labelledby="cartTitle" onClose={() => setPaymentReturn(false)}>
      <div className="cartHeading">
        <h2 id="cartTitle">{paymentReturn ? t('Payment status') : t('Cart · ') + count}</h2>
        <button className="close" aria-label={t("Close cart")} onClick={() => cartDialog.current?.close()}>×</button>
      </div>
      {!paymentReturn && !count && <p className="empty">{t("Your cart is empty. Use the ＋ button to add an item.")}</p>}
      {lines.map(({product:p,quantity:q}) => <div className="line" key={p.id}><ProductImage src={p.imageUrl}/><div><strong>{displayName(p)}</strong><p>{money(p.priceCents)}</p><button aria-label={t('Decrease quantity: ')+displayName(p)} onClick={() => add(p,-1)}>−</button> {q} <button disabled={q>=p.stock} aria-label={t('Increase quantity: ')+displayName(p)} onClick={() => add(p)}>＋</button></div></div>)}
      {!paymentReturn && <div className="sum">{t("Total")} <b>{money(lines.reduce((sum,l) => sum+l.quantity*l.product.priceCents,0))}</b></div>}
      {expired && <p role="alert">{t('Your session expired. Sign in again.')}</p>}
      {user ? <CustomerCheckout key={user.id} onSessionExpired={expireSession}
        items={lines.map(l => ({ productId: l.product.id, quantity: l.quantity }))}
        onOrdered={submitted => cart(current => current.map(line => {
          const ordered = submitted.find(item => item.productId === line.product.id)
          return { ...line, quantity: line.quantity - (ordered?.quantity ?? 0) }
        }).filter(line => line.quantity > 0))}/>
        : (count > 0 || expired || paymentReturn) && <button className="cartLogin" onClick={() => setAuthOpen(true)}>{t("Sign in to check out")}</button>}
    </dialog>
    <footer><b className="brand"><img src="/catix.png" alt=""/>Cat<span>ix</span></b><div className="storeLinks">
      <button lang={locale === 'uk' ? 'en' : 'uk'} onClick={() => switchLanguage(locale === 'uk' ? 'en' : 'uk')}>{locale === 'uk' ? 'English' : 'Українська'}</button>
      <a href={locale === 'uk' ? '/contacts.html#uk' : '/contacts.html'}>{t("Contacts")}</a>
      <a href={language === 'uk' ? '/shopping.html#uk' : '/shopping.html'}>{t("Payment, delivery and returns")}</a>
      <a href={language === 'uk' ? '/privacy.html#uk' : '/privacy.html'}>{t("Privacy Policy")}</a>
      <a href={language === 'uk' ? '/terms.html#uk' : '/terms.html'}>{t("Terms of Service")}</a>
    </div></footer>
    {detail !== null && <dialog ref={dialog} className="productPreview" onClose={() => open(null)}>
      <button className="close" aria-label={t("Close")} onClick={() => dialog.current?.close()}>×</button>
      {detailError ? <p role="alert">{t("Could not load product details.")}</p> : !item ? <Skeleton count={1}/> : <>
        <ProductImage className="detailPic" src={item.imageUrl}/>
        <h2>{displayName(item)}</h2>
        <p className="productDescription">{language === 'uk' ? catalogUk[item.name]?.[1] ?? item.description : item.description}</p>
        <p>{stockStatus(item.stock)}</p>
        <b>{money(item.priceCents)}</b>{' '}
        <button className="primary" disabled={!!atStockLimit} onClick={() => addFromPreview(item)}>
          {t("Add to cart")}
        </button>
      </>}
    </dialog>}
  </div>
}
export default App
