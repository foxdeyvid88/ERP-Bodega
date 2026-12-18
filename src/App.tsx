import { lazy, Suspense, useEffect, useState } from 'react'
import { useApp, selectStaff, selectStore } from './state/store'
import { SyntechLogo, Icon, Toaster, toast } from './ui/kit'
import { ROLE_LABEL } from './lib/types'
import { isBossRole, visibleNav, bottomIds, INV_SHORTCUT, INV_NAV, type NavId } from './nav'
import { cloudConfigured, linkError, needsPassword } from './lib/supabase'
import { AuthScreen, Onboarding, StoreSetup, ModoSetup, SetPassword } from './pages/Auth'
import { PinGateHost, unlockBoss } from './ui/PinGate'
import Vender from './pages/Vender'
import Inventario, { type InvTab } from './pages/Inventario'
import Fiado from './pages/Fiado'
import Caja from './pages/Caja'
const Panel = lazy(() => import('./pages/Panel'))
const Config = lazy(() => import('./pages/Config'))
const Ventas = lazy(() => import('./pages/Ventas'))
import Plan from './pages/Plan'

export default function App() {
  const ready = useApp(s => s.ready)
  const mode = useApp(s => s.mode)
  const userEmail = useApp(s => s.userEmail)
  const company = useApp(s => s.company)
  const stores = useApp(s => s.stores)
  const deviceStoreId = useApp(s => s.deviceStoreId)
  const store = useApp(selectStore)

  useEffect(() => {
    void useApp.getState().init()
    const on = () => useApp.getState().setOnline(true), off = () => useApp.getState().setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    const t = setInterval(() => { void useApp.getState().flush(); void useApp.getState().pull() }, 60_000)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t) }
  }, [])

  const [modo, setModoState] = useState<boolean>(() => sessionStorage.getItem('bodega.modo') === '1')
  const elegirModo = (admin: boolean) => { sessionStorage.setItem('bodega.modo', '1'); setModoState(true); if (admin) setTimeout(() => unlockBoss(), 50) }
  useEffect(() => { if (ready && mode === 'none') { sessionStorage.removeItem('bodega.modo'); setModoState(false) } }, [ready, mode])
  const [pwdLink, setPwdLink] = useState(needsPassword)
  useEffect(() => { if (linkError) { toast('El enlace del correo venció o ya se usó. Toca «¿Olvidaste tu contraseña?» para recibir uno nuevo.', 'coral'); history.replaceState(null, '', window.location.pathname) } }, [])
  let body
  if (!ready) body = <div className="h-full flex items-center justify-center text-muted font-bold">Cargando…</div>
  else if (mode === 'none') body = <AuthScreen cloud={cloudConfigured} />
  else if (pwdLink && mode === 'cloud') body = <SetPassword email={userEmail} onDone={() => setPwdLink(false)} />
  else if (!company) body = <Onboarding />
  else if (!store || !stores.some(s => s.id === deviceStoreId)) body = <StoreSetup />
  else if (!modo) body = <ModoSetup onVender={() => elegirModo(false)} onAdministrar={() => elegirModo(true)} />
  else body = <Shell />

  return <>{body}<PinGateHost /><Toaster /></>
}

function SyncBadge() {
  const online = useApp(s => s.online)
  const pending = useApp(s => s.outbox.length)
  const err = useApp(s => s.syncError)
  const mode = useApp(s => s.mode)
  const syncing = useApp(s => s.syncing)
  if (mode === 'demo') return <span className="inline-flex items-center gap-1 bg-critSoft text-crit px-2.5 py-1 rounded-full text-[11px] font-bold">Modo demo</span>
  if (!online) return <span className="inline-flex items-center gap-1 bg-critSoft text-crit px-2.5 py-1 rounded-full text-[11px] font-bold"><Icon name="cloudOff" className="w-4 h-4" />Sin internet{pending ? ` · ${pending} por enviar` : ''}</span>
  if (pending || syncing) return <button onClick={() => void useApp.getState().flush()} className="inline-flex items-center gap-1 bg-critSoft text-crit px-2.5 py-1 rounded-full text-[11px] font-bold">Enviando {pending}…</button>
  if (err) return <button onClick={() => void useApp.getState().flush()} title={err} className="inline-flex items-center gap-1 bg-critSoft text-crit px-2.5 py-1 rounded-full text-[11px] font-bold">Error de sync · reintentar</button>
  return <span className="inline-flex items-center gap-1 bg-electricSoft text-electricDark px-2.5 py-1 rounded-full text-[11px] font-bold"><Icon name="cloud" className="w-4 h-4" stroke={2.2} />Todo guardado</span>
}

function Shell() {
  const staff = useApp(selectStaff)
  const store = useApp(selectStore)!
  const stores = useApp(s => s.stores)
  const screen = useApp(s => s.screen)
  const isBoss = isBossRole(staff.role)
  const [tab, setTab] = useState<NavId>('vender')
  const [menu, setMenu] = useState(false)
  const blocks = visibleNav(staff.role)
  const all = blocks.flatMap(b => b.items)
  const bottom = bottomIds(staff.role).map(id => all.find(i => i.id === id)!).filter(Boolean)
  const fullScreenFlow = tab === 'vender' && screen !== 'vender'
  const [invTab, setInvTab] = useState<InvTab>('productos')
  const go = (id: NavId) => { const sub = id === 'inventario' ? 'productos' : INV_SHORTCUT[id]; if (sub) { setInvTab(sub); setTab('inventario') } else setTab(id); setMenu(false) }
  const active: NavId = tab === 'inventario' ? INV_NAV[invTab] : tab
  const guest = !staff.id
  // si se bloquea el modo jefe estando en una pantalla de jefe, vuelve a vender
  useEffect(() => { setTab(t => (visibleNav(staff.role).some(b => b.items.some(i => i.id === t)) ? t : 'vender')) }, [staff.role])
  // bloqueo por inactividad del modo jefe (10 min)
  useEffect(() => {
    if (guest) return
    let last = Date.now()
    const touch = () => { last = Date.now() }
    window.addEventListener('pointerdown', touch); window.addEventListener('keydown', touch)
    const t = setInterval(() => { if (Date.now() - last > 10 * 60_000) { useApp.getState().logoutStaff(); toast('Modo jefe bloqueado por inactividad') } }, 20_000)
    return () => { window.removeEventListener('pointerdown', touch); window.removeEventListener('keydown', touch); clearInterval(t) }
  }, [guest])

  return (
    <div className="h-full overflow-hidden flex flex-col md:flex-row bg-canvas">
      {/* barra lateral (escritorio) */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col bg-black text-white p-4 overflow-y-auto no-scrollbar">
        <div className="px-2 mb-5"><SyntechLogo className="text-[26px]" /><p className="text-[11px] font-semibold text-white/50 mt-1.5 tracking-wide">BODEGA · {store.name}</p></div>
        <nav className="flex-1 space-y-4">
          {blocks.map(b => (
            <div key={b.title}>
              <p className="px-3 mb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white/40">{b.title}</p>
              {b.items.map(n => (
                <button key={n.id} onClick={() => go(n.id)} className={`pressable w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-[14px] ${active === n.id ? 'bg-electric text-white shadow-float' : 'text-white/70 hover:bg-white/10'}`}>
                  <Icon name={n.icon} className="w-[18px] h-[18px]" />{n.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-4 space-y-2">
          <SyncBadge />
          <button onClick={() => setMenu(true)} className="pressable w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/10 text-[13px] font-bold"><Icon name="user" className="w-4 h-4" /><span className="truncate">{guest ? 'Modo venta' : staff.name}</span><span className="ml-auto text-[10px] font-semibold text-brand">{guest ? 'Equipo' : ROLE_LABEL[staff.role]}</span></button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {!fullScreenFlow && (
          <header className="md:hidden shrink-0 flex items-center justify-between gap-2 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2">
            <div className="min-w-0">
              <SyntechLogo dark={false} className="text-[17px]" />
              <p className="text-[12px] font-semibold text-muted truncate mt-0.5">{store.name}{isBoss && <span className="ml-1.5 align-middle bg-electricSoft text-electricDark text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-full">Administrador</span>}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <SyncBadge />
              <button onClick={() => setMenu(true)} aria-label="Abrir menú" className="pressable w-11 h-11 rounded-xl bg-white border border-line flex items-center justify-center"><Icon name="dots" /></button>
            </div>
          </header>
        )}

        <main className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
          <Suspense fallback={<p className="p-6 text-muted font-bold">Cargando…</p>}>
            {tab === 'vender' && <Vender />}
            {tab === 'caja' && <Caja />}
            {tab === 'ventas' && <Ventas go={go} />}
            {tab === 'inventario' && <Inventario tab={invTab} setTab={setInvTab} />}
            {tab === 'clientes' && <Fiado />}
            {tab === 'reportes' && isBoss && <Panel go={go} />}
            {tab === 'bodegas' && isBoss && <Plan section="bodegas" />}
            {tab === 'config' && isBoss && <Config />}
            {tab === 'equipo' && isBoss && <Plan section="equipo" />}
          </Suspense>
        </main>

        {!fullScreenFlow && (
          <nav className="md:hidden shrink-0 bg-white border-t border-line px-2 pt-2 safe-b grid gap-1" style={{ gridTemplateColumns: `repeat(${bottom.length}, 1fr)` }}>
            {bottom.map(n => (
              <button key={n.id} onClick={() => go(n.id)} className={`pressable flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl ${(n.id === 'inventario' ? tab === 'inventario' : active === n.id) ? 'text-electric bg-electricSoft/70' : 'text-muted'}`}>
                <Icon name={n.icon} /><span className={`text-[11px] ${(n.id === 'inventario' ? tab === 'inventario' : active === n.id) ? 'font-extrabold' : 'font-semibold'}`}>{n.short ?? n.label}</span>
              </button>
            ))}
          </nav>
        )}
      </div>

      <Drawer open={menu} onClose={() => setMenu(false)}>
        <div className="flex items-center justify-between mb-3 pr-12"><div><h3 className="text-[20px] font-extrabold">{guest ? 'Modo venta' : staff.name}</h3><p className="text-[13px] text-muted">{guest ? 'Cada venta pide tu PIN' : ROLE_LABEL[staff.role]} · {store.name}</p></div></div>
        <div className="space-y-3">
          {blocks.map(b => (
            <div key={b.title} className="md:hidden">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted mb-1">{b.title}</p>
              <div className="grid grid-cols-2 gap-2">
                {b.items.map(n => <button key={n.id} onClick={() => go(n.id)} className={`pressable min-h-[48px] px-3 rounded-xl border-2 flex items-center gap-2 text-[13px] font-bold text-left ${active === n.id ? 'border-electric bg-electricSoft text-electricDark' : 'border-line'}`}><Icon name={n.icon} className="w-4 h-4 shrink-0" />{n.label}</button>)}
              </div>
            </div>
          ))}
          {isBoss && stores.length > 1 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted mb-1">Bodega en este equipo</p>
              <div className="space-y-2">
                {stores.filter(s => s.active).map(s => (
                  <button key={s.id} onClick={() => { useApp.getState().setDeviceStore(s.id); setMenu(false); toast(`Viendo: ${s.name}`) }}
                    className={`pressable w-full min-h-[50px] px-4 rounded-xl border-2 flex items-center justify-between text-left ${s.id === store.id ? 'border-electric bg-electricSoft text-electricDark' : 'border-line'}`}>
                    <span><span className="block font-bold text-[14px]">{s.name}</span><span className="block text-[12px] opacity-75">{s.comuna}</span></span>
                    {s.id === store.id && <span className="text-[11px] font-extrabold bg-electric text-white px-2.5 py-0.5 rounded-full">Activa</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
          {guest
            ? <button className="btn-soft w-full" onClick={() => { setMenu(false); unlockBoss() }}><Icon name="shield" />Entrar al modo administrador</button>
            : <button className="btn-soft w-full" onClick={() => { useApp.getState().logoutStaff(); setMenu(false) }}><Icon name="shield" />Salir del modo administrador</button>}
          <button className="btn-coral w-full" onClick={() => { if (confirm('¿Cerrar sesión en este dispositivo?')) void useApp.getState().signOut() }}><Icon name="logout" />Cerrar sesión del equipo</button>
        </div>
      </Drawer>
    </div>
  )
}

/** Barra desplegable a la derecha (los tres puntitos del teléfono). */
function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <aside onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" className="w-[88%] max-w-sm h-full bg-white p-5 pt-[max(env(safe-area-inset-top),20px)] overflow-y-auto no-scrollbar safe-b shadow-2xl">
        <button onClick={onClose} aria-label="Cerrar menú" className="pressable float-right w-10 h-10 rounded-xl bg-canvas flex items-center justify-center"><Icon name="close" /></button>
        {children}
      </aside>
    </div>
  )
}
