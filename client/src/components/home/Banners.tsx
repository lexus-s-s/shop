import { t } from '../../language'
import { useEffect, useRef, useState } from 'react'
import type { Category } from '../catalog/categories'
import './Banners.css'

const banners = [
  { image: 'electronics', title: 'Tech for', accent: 'new ideas', category: 'electronics', link: 'Electronics' },
  { image: 'home', title: 'Comfort in', accent: 'every detail', category: 'home', link: 'Home essentials' },
  { image: 'shoes', title: 'Made for', accent: 'city life', category: 'mens-shoes', link: 'Men’s shoes' },
]

type Props = {
  categories: Category[]
  onSelect: (categoryId: number | null) => void
}

export function Banners({ categories, onSelect }: Props) {
  const [current, setCurrent] = useState(0)
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const touch = useRef<React.Touch | null>(null)
  const banner = banners[current]
  const category = categories.find(item => item.slug === banner.category)

  function move(direction: number) {
    setCurrent(index => (index + direction + banners.length) % banners.length)
  }

  useEffect(() => {
    if (paused || hovered) return
    const timer = window.setTimeout(() => move(1), 6500)
    return () => window.clearTimeout(timer)
  }, [current, paused, hovered])

  return (
    <section className="banners" aria-label={t("Featured collections")} aria-roledescription={t("Carousel")}
      onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }}
      onPointerLeave={() => setHovered(false)}
      onFocus={event => { if (event.target.matches(':focus-visible')) setPaused(true) }}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft') move(-1)
        if (event.key === 'ArrowRight') move(1)
      }}
      onTouchStart={event => { touch.current = event.touches.length === 1 ? event.touches[0] : null }}
      onTouchEnd={event => {
        if (!touch.current) return
        const end = event.changedTouches[0]
        const dx = end.clientX - touch.current.clientX
        const dy = end.clientY - touch.current.clientY
        touch.current = null
        if (Math.abs(dx) > Math.max(40, Math.abs(dy))) move(dx < 0 ? 1 : -1)
      }}>
      {banners.map((item, index) => (
        <img key={item.image} src={'/banners/' + item.image + '.webp'} alt=""
          fetchPriority={index === 0 ? 'high' : 'low'} className={index === current ? 'visible' : ''}/>
      ))}
      <button className="bannerLink" onClick={() => onSelect(category?.id ?? null)}>
        <span className="bannerTitle">{t(banner.title)}<br/><strong>{t(banner.accent)}</strong></span>
        <span className="bannerAction">{t(category ? banner.link : 'All products')} <span aria-hidden="true">→</span></span>
      </button>
      <div className="bannerControls">
        <button className={paused ? 'play' : 'pause'} aria-label={t(paused ? 'Play slideshow' : 'Pause slideshow')}
          onClick={() => {
            setHovered(false)
            setPaused(!paused)
          }}/>
        {banners.map((item, index) => (
          <button key={item.image} className="dot" aria-label={t(item.link)} aria-current={current === index}
            onClick={() => setCurrent(index)}/>
        ))}
        <button className="previous" aria-label={t("Previous slide")} onClick={() => move(-1)}/>
        <button className="next" aria-label={t("Next slide")} onClick={() => move(1)}/>
      </div>
    </section>
  )
}
