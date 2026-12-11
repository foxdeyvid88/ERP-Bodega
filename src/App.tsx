import { lazy, Suspense, useEffect, useState } from 'react'
import { useApp, selectStaff, selectStore } from './state/store'
import { Icon, Toaster, Sheet, toast } from './ui/kit'
import { cloudConfigured } from './lib/supabase'
import { AuthScreen, Onboarding, PinScreen, StoreSetup } from './pages/Auth'
import Vender from './pages/Vender'
import Productos from './pages/Productos'
import Fiado from './pages/Fiado'
import Caja from './pages/Caja'
const Panel = lazy(() => import('./pages/Panel'))
import Plan from './pages/Plan'

type Tab = 'vender' | 'productos' | 'fiado' | 'caja' | 'panel' | 'plan'

export default function App() {
  const ready = useApp(s => s.ready)
  const mode = useApp(s => s.mode)
  const company = useApp(s => s.company)
  const stores = useApp(s => s.stores)
  const deviceStoreId = useApp(s => s.deviceStoreId)
  const staff = useApp(selectStaff)
  const store = useApp(selectStore)

  useEffect(() => {
    void useApp.getState().init()
    const on = () => useApp.getState().setOnline(true), off = () => useApp.getState().setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    const t = setInterval(() => { void useApp.getState().flush(); void useApp.getState().pull() }, 60_000)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t) }
  }, [])

  let body
  if (!ready) body = <div className="h-full flex items-center justify-center text-bodega-muted font-bold">Cargando…</div>
  else if (mode === 'none') body = <AuthScreen cloud={cloudConfigured} />
  else if (!company) body = <Onboarding />
  else if (!store || !stores.some(s => s.id === deviceStoreId)) body = <StoreSetup />
  else if (!staff) body = <PinScreen />
  else body = <Shell />

  return <>{body}<Toaster /></>
}

function SyncBadge() {
  const online = useApp(s => s.online)
  const pending = useApp(s => s.outbox.length)
  const err = useApp(s => s.syncError)
  const mode = useApp(s => s.mode)
  const syncing = useApp(s => s.syncing)
  if (mode === 'demo') return <span className="inline-flex items-center gap-1 bg-bodega-coralSoft text-bodega-coral px-2.5 py-1 rounded-full text-[11px] font-bold">Modo demo</span>
  if (!online) return <span className="inline-flex items-center gap-1 bg-bodega-coralSoft text-bodega-coral px-2.5 py-1 rounded-full text-[11px] font-bold"><Icon name="cloudOff" className="w-4 h-4" />Sin internet{pending ? ` · ${pending} por enviar` : ''}</span>
  if (pending || syncing) return <button onClick={() => void useApp.getState().flush()} className="inline-flex items-center gap-1 bg-bodega-coralSoft text-bodega-coral px-2.5 py-1 rounded-full text-[11px] font-bold">Enviando {pending}…</button>
  if (err) return <button onClick={() => void useApp.getState().flush()} title={err} className="inline-flex items-center gap-1 bg-bodega-coralSoft text-bodega-coral px-2.5 py-1 rounded-full text-[11px] font-bold">Error de sync · reintentar</button>
  return <span className="inline-flex items-center gap-1 bg-bodega-greenSoft text-bodega-greenDark px-2.5 py-1 rounded-full text-[11px] font-bold"><Icon name="cloud" className="w-4 h-4" stroke={2.2} />Todo guardado</span>
}

function Shell() {
  const staff = useApp(selectStaff)!
  const store = useApp(selectStore)!
  const stores = useApp(s => s.stores)
  const screen = useApp(s => s.screen)
  const [tab, setTab] = useState<Tab>('vender')
  const [menu, setMenu] = useState(false)
  const isBoss = staff.role !== 'cashier'

  const nav: { id: Tab; label: string; icon: string }[] = [
    { id: 'vender', label: 'Vender', icon: 'vender' },
    { id: 'productos', label: 'Productos', icon: 'productos' },
    { id: 'fiado', label: 'Fiado', icon: 'fiado' },
    { id: 'caja', label: 'Caja', icon: 'caja' },
    ...(isBoss ? [{ id: 'panel' as Tab, label: 'Panel', icon: 'panel' }] : []),
  ]
  const fullScreenFlow = tab === 'vender' && screen !== 'vender'
  const cols = nav.length

  return (
    <div className="h-full overflow-hidden flex flex-col md:flex-row bg-bodega-bg">
      {/* barra lateral (escritorio) */}
      <aside className="hidden md:flex w-60 shrink-0 flex-col bg-bodega-ink text-white p-4 gap-1">
        <div className="flex items-center gap-2.5 mb-4 px-1">
          <div className="w-9 h-9 rounded-xl bg-bodega-green flex items-center justify-center font-extrabold text-lg">B</div>
          <div className="leading-tight"><p className="font-extrabold">Bodega</p><p className="text-[11px] text-white/60">{store.name}</p></div>
        </div>
        {[...nav, ...(isBoss ? [{ id: 'plan' as Tab, label: 'Mi Plan', icon: 'plan' }] : [])].map(n => (
          <button key={n.id} onClick={() => setTab(n.id)} className={`pressable flex items-center gap-3 px-3 py-3 rounded-2xl font-bold text-[14px] ${tab === n.id ? 'bg-bodega-green text-white' : 'text-white/75 hover:bg-white/10'}`}>
            <Icon name={n.icon} />{n.label}
          </button>
        ))}
        <div className="mt-auto space-y-2">
          <SyncBadge />
          <button onClick={() => setMenu(true)} className="pressable w-full flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-white/10 text-[13px] font-bold"><Icon name="user" className="w-4 h-4" />{staff.name}</button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* cabecera (móvil) */}
        {!fullScreenFlow && (
          <header className="md:hidden shrink-0 flex items-center justify-between gap-2 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2">
            <button onClick={() => setMenu(true)} className="pressable text-left min-w-0">
              <p className="text-[13px] font-semibold text-bodega-muted flex items-center gap-1 truncate">{store.name}<Icon name="chevron" className="w-4 h-4 shrink-0" /></p>
              <p className="text-[12px] font-bold text-bodega-ink flex items-center gap-1"><Icon name="user" className="w-3.5 h-3.5" />{staff.name}</p>
            </button>
            <SyncBadge />
          </header>
        )}

        <main className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
          {tab === 'vender' && <Vender />}
          {tab === 'productos' && <Productos />}
          {tab === 'fiado' && <Fiado />}
          {tab === 'caja' && <Caja />}
          {tab === 'panel' && isBoss && <Suspense fallback={<p className="p-6 text-bodega-muted font-bold">Cargando…</p>}><Panel /></Suspense>}
          {tab === 'plan' && isBoss && <Plan />}
        </main>

        {/* navegación inferior (móvil) */}
        {!fullScreenFlow && (
          <nav className={`md:hidden shrink-0 bg-white border-t border-bodega-border px-2 pt-2 safe-b grid gap-1`} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {nav.map(n => (
              <button key={n.id} onClick={() => setTab(n.id)} className={`pressable flex flex-col items-center justify-center gap-1 py-1.5 rounded-2xl ${tab === n.id ? 'text-bodega-green bg-bodega-greenSoft/70' : 'text-bodega-muted'}`}>
                <Icon name={n.icon} /><span className={`text-[12px] ${tab === n.id ? 'font-extrabold' : 'font-semibold'}`}>{n.label}</span>
              </button>
            ))}
          </nav>
        )}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)}>
        <h3 className="text-[20px] font-extrabold mb-1">{staff.name}</h3>
        <p className="text-[13px] text-bodega-muted mb-4">{staff.role === 'owner' ? 'Dueño' : staff.role === 'admin' ? 'Administrador' : 'Cajero'} · {store.name}</p>
        <div className="space-y-2">
          {isBoss && stores.length > 1 && stores.filter(s => s.active).map(s => (
            <button key={s.id} onClick={() => { useApp.getState().setDeviceStore(s.id); setMenu(false); toast(`Viendo: ${s.name}`) }}
              className={`pressable w-full min-h-[54px] px-4 rounded-2xl border-2 flex items-center justify-between text-left ${s.id === store.id ? 'border-bodega-green bg-bodega-greenSoft text-bodega-greenDark' : 'border-bodega-border'}`}>
              <span><span className="block font-bold text-[14px]">{s.name}</span><span className="block text-[12px] opacity-75">{s.comuna}</span></span>
              {s.id === store.id && <span className="text-[11px] font-extrabold bg-bodega-green text-white px-2.5 py-0.5 rounded-full">Activa</span>}
            </button>
          ))}
          {isBoss && <button className="btn-soft w-full md:hidden" onClick={() => { setTab('plan'); setMenu(false) }}><Icon name="plan" />Mi Plan y bodegas</button>}
          <button className="btn-soft w-full" onClick={() => { useApp.getState().logoutStaff(); setMenu(false) }}><Icon name="swap" />Cambiar de usuario (PIN)</button>
          <button className="btn-coral w-full" onClick={() => { if (confirm('¿Cerrar sesión en este dispositivo?')) void useApp.getState().signOut() }}><Icon name="logout" />Cerrar sesión</button>
        </div>
      </Sheet>
    </div>
  )
}
