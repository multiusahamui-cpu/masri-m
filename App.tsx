import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { ShariaPrinciples } from './components/ShariaPrinciples';
import { ProductShowcase } from './components/ProductShowcase';
import { HomeBanners } from './components/HomeBanners';
import { ContactSection, Faq, FloatingWhatsApp, HowToOrder, Promises, ServiceStrip } from './components/site/SiteSections';
import { PromoPage, ServicePage } from './components/site/SitePages';
import { RolePortals } from './components/RolePortals';
import { Partners } from './components/Partners';
import { Footer } from './components/Footer';
import { VirtualAssistant } from './components/VirtualAssistant';
import { PublicCreditApplication, PublicCreditTrack } from './components/credit/PublicCreditPages';
import { ApplyPrefill } from './components/credit/ApplyForm';
import { CheckoutPage, OrderTrackPage } from './components/shop/ShopPages';
import { CustomerAccount } from './components/account/CustomerAccount';
import { RoleLogin } from './components/RoleLogin';
// Dashboard staf dimuat terpisah agar website nasabah lebih ringan
const RoleDashboard = lazy(() => import('./components/RoleDashboard').then((m) => ({ default: m.RoleDashboard })));
import { AboutPage } from './components/StaticPages';
import { LegalPage } from './components/legal/LegalPages';
import { CareersPage } from './components/CareersPage';
import { AuthUser, PageView, RoleType } from './types';
import { api } from './lib/api';
import { useLocale } from './lib/i18n';

/**
 * Navigasi tercatat di riwayat browser: tombol back browser / gesture kembali di HP pindah ke halaman sebelumnya
 * di dalam situs (bukan keluar), alamat #/… bisa dimuat ulang, dan posisi gulir beranda dipulihkan.
 */
const HASH: Partial<Record<PageView, string>> = {
  home: '', checkout: 'keranjang', 'order-track': 'lacak', account: 'akun', service: 'layanan', promo: 'promo', about: 'tentang',
  terms: 'syarat', privacy: 'privasi', careers: 'karir', 'credit-application': 'ajukan', 'credit-track': 'lacak-pengajuan', 'internal-portal': 'staf',
};
const viewFromHash = (): PageView | null => {
  const h = window.location.hash.replace(/^#\/?/, '');
  const hit = (Object.entries(HASH) as [PageView, string][]).find(([, v]) => v && v === h);
  return hit ? hit[0] : null;
};
interface NavState { view: PageView; idx: number; y?: number; orderNo?: string; appNo?: string }
const navState = () => (window.history.state ?? null) as NavState | null;
/** Jadwal pemulihan posisi gulir yang masih berjalan — dibatalkan setiap pindah halaman. */
let restoreTimers: ReturnType<typeof setTimeout>[] = [];
const cancelRestore = () => { restoreTimers.forEach(clearTimeout); restoreTimers = []; };

function App() {
  const { t } = useLocale();
  const [view, setViewState] = useState<PageView>(() => viewFromHash() ?? 'home');
  const [activeRole, setActiveRole] = useState<RoleType | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [creditPrefill, setCreditPrefill] = useState<ApplyPrefill | undefined>(undefined);
  const [trackAppNo, setTrackAppNo] = useState<string | undefined>(undefined);
  const [trackOrderNo, setTrackOrderNo] = useState<string | undefined>(undefined);
  const [trackPhone, setTrackPhone] = useState<string | undefined>(undefined);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  
  // Dark Mode State
  const [isDarkMode, setIsDarkMode] = useState(false);

  /** Pindah halaman + catat di riwayat browser (replace = ganti entri sekarang, mis. setelah login). */
  const setView = (v: PageView, opts: { replace?: boolean; orderNo?: string; appNo?: string } = {}) => {
    cancelRestore();
    const cur = navState();
    const url = `${window.location.pathname}${HASH[v] ? `#/${HASH[v]}` : ''}`;
    if (opts.replace || !cur) {
      window.history.replaceState({ view: v, idx: cur?.idx ?? 0, orderNo: opts.orderNo, appNo: opts.appNo } satisfies NavState, '', url);
    } else if (cur.view !== v || opts.orderNo || opts.appNo) {
      window.history.replaceState({ ...cur, y: Math.round(window.scrollY) }, '');    // ingat posisi gulir halaman yang ditinggalkan
      window.history.pushState({ view: v, idx: cur.idx + 1, orderNo: opts.orderNo, appNo: opts.appNo } satisfies NavState, '', url);
    }
    setViewState(v);
    if (v !== 'home' && v !== cur?.view) window.scrollTo(0, 0);
  };
  /** Tombol "Kembali" di halaman: mundur di riwayat bila halaman sebelumnya bagian situs ini, selain itu ke beranda. */
  const goBack = () => {
    if ((navState()?.idx ?? 0) > 0) window.history.back();
    else handleNavigate('home');
  };

  // Tautan dari WhatsApp / email: ?lacak=ORD-... atau ?pengajuan=APP-...; entri riwayat pertama
  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const q = new URLSearchParams(window.location.search);
    const ord = q.get('lacak'), app = q.get('pengajuan');
    const initial: PageView = ord ? 'order-track' : app ? 'credit-track' : q.has('akun') ? 'account' : viewFromHash() ?? 'home';
    if (ord) setTrackOrderNo(ord);
    if (app) setTrackAppNo(app);
    window.history.replaceState({ view: initial, idx: 0, orderNo: ord ?? undefined, appNo: app ?? undefined } satisfies NavState, '', `${window.location.pathname}${HASH[initial] ? `#/${HASH[initial]}` : ''}`);
    setViewState(initial);
    const onPop = (e: PopStateEvent) => {
      const st = e.state as NavState | null;
      const v = st?.view ?? viewFromHash() ?? 'home';
      setViewState(v === 'dashboard' ? 'home' : v);
      setTrackPhone(undefined);
      if (st?.orderNo) setTrackOrderNo(st.orderNo);
      if (st?.appNo) setTrackAppNo(st.appNo);
      if (v === 'home') setActiveRole(null);
      // Pulihkan posisi gulir setelah halaman tergambar. Beranda memuat banner & katalog bertahap sehingga tingginya
      // berubah beberapa saat -> dicek ulang sampai stabil; berhenti bila pengguna sudah menggulir sendiri.
      const y = st?.y ?? 0;
      cancelRestore();
      let touched = false;
      const stop = () => { touched = true; };
      ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => window.addEventListener(ev, stop, { once: true, passive: true }));
      restoreTimers = [30, 200, 500, 900, 1500, 2200].map((ms) => setTimeout(() => { if (!touched && Math.abs(window.scrollY - y) > 30) window.scrollTo(0, y); }, ms));
      restoreTimers.push(setTimeout(() => ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => window.removeEventListener(ev, stop)), 2300));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Initialize Dark Mode from LocalStorage
  useEffect(() => {
    if (localStorage.theme === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      setIsDarkMode(true);
      document.documentElement.classList.add('dark');
    } else {
      setIsDarkMode(false);
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = () => {
    if (isDarkMode) {
      document.documentElement.classList.remove('dark');
      localStorage.theme = 'light';
      setIsDarkMode(false);
    } else {
      document.documentElement.classList.add('dark');
      localStorage.theme = 'dark';
      setIsDarkMode(true);
    }
  };

  // Handle navigation
  const handleNavigate = (newView: PageView, sectionId?: string) => {
    setView(newView);
    setTrackPhone(undefined);
    
    if (newView === 'home') {
      setActiveRole(null);
      setSelectedProductId(null);
      // Wait for render to complete before scrolling
      setTimeout(() => {
        if (sectionId) {
          const element = document.getElementById(sectionId);
          element?.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 100);
    }
  };

  const handleRegisterClick = (prefill?: ApplyPrefill) => {
    setCreditPrefill(prefill);
    setView('credit-application');
  };

  const handleRoleSelect = (role: RoleType) => {
    setActiveRole(role);
    setView('dashboard', { replace: true });
  };

  const handleAuthenticated = (user: AuthUser) => {
    setAuthUser(user);
    setActiveRole(user.roleCode);
    setView('dashboard', { replace: true });
  };

  const handleLogout = () => {
    if (authUser) {
      api.post('/auth/logout').catch(() => undefined);
      setAuthUser(null);
    }
    setActiveRole(null);
    setView('home');
  };

  // Routing Logic
  if (view === 'dashboard' && activeRole) {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-slate-500">Memuat dashboard…</div>}>
        <RoleDashboard
          role={activeRole}
          authUser={authUser}
          onLogout={handleLogout}
          isDarkMode={isDarkMode}
          toggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  if (view === 'internal-portal') {
    return (
      <RoleLogin 
        onSelectRole={handleRoleSelect} 
        onAuthenticated={handleAuthenticated}
        onBack={goBack} 
        isDarkMode={isDarkMode}
        toggleTheme={toggleTheme}
      />
    );
  }

  if (view === 'about') {
    return <AboutPage onBack={goBack} />;
  }

  if (view === 'terms') {
    return <LegalPage kind="terms" onBack={goBack} />;
  }

  if (view === 'privacy') {
    return <LegalPage kind="privacy" onBack={goBack} />;
  }

  if (view === 'careers') {
    return <CareersPage onBack={goBack} />;
  }

  // Public Website Home & Sub-pages
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-sans selection:bg-masri-primary selection:text-white transition-colors duration-300">
      <Header 
        currentView={view} 
        onNavigate={handleNavigate} 
        isDarkMode={isDarkMode}
        toggleTheme={toggleTheme}
      />
      
      <main>
        {view === 'home' && (
          <div className="animate-in fade-in duration-500 pt-20">
            <Hero onExplore={() => handleNavigate('home', 'catalog')} />
            <ServiceStrip />
            <HomeBanners />
            <Partners />
            <ShariaPrinciples />
            <ProductShowcase onApply={handleRegisterClick} onCheckout={() => setView('checkout')} />
            <HowToOrder onCatalog={() => handleNavigate('home', 'catalog')} onApply={() => handleRegisterClick()} />
            <Promises />
            <Faq limit={6} onMore={() => handleNavigate('service')} />
            <ContactSection maxBranches={6} onAll={() => handleNavigate('service')} />
            <RolePortals />
            
            {/* Call to Action Section */}
            <section className="bg-masri-primary py-20 relative overflow-hidden">
              <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
              <div className="max-w-4xl mx-auto px-4 text-center relative z-10">
                <h2 className="text-3xl md:text-5xl font-bold text-white mb-6">{t('cta.title')}</h2>
                <p className="text-xl text-green-100 mb-10">
                  {t('cta.lead')}
                </p>
                <div className="flex flex-col sm:flex-row justify-center gap-4">
                  <button onClick={() => handleRegisterClick()} className="px-8 py-4 bg-masri-gold text-white font-bold rounded-full hover:bg-amber-600 transition-colors shadow-xl text-lg">
                    {t('cta.apply')}
                  </button>
                  <button onClick={() => { setTrackAppNo(undefined); setTrackPhone(undefined); setView('credit-track'); }} className="px-8 py-4 bg-white text-masri-primary font-bold rounded-full hover:bg-gray-100 transition-colors shadow-xl text-lg">
                    {t('cta.track')}
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {view === 'credit-application' && (
          <PublicCreditApplication
            prefill={creditPrefill}
            onBack={goBack}
            onTrack={(no) => { setTrackAppNo(no); setTrackPhone(undefined); setView('credit-track', { appNo: no }); }}
          />
        )}
        {view === 'credit-track' && <PublicCreditTrack key={`${trackAppNo}-${trackPhone}`} initialAppNo={trackAppNo} initialPhone={trackPhone} onBack={goBack} />}
        {view === 'service' && <ServicePage onBack={goBack} />}
        {view === 'promo' && <PromoPage onBack={goBack} onApply={handleRegisterClick} onCheckout={() => setView('checkout')} />}
        {view === 'checkout' && <CheckoutPage onBack={goBack} onTrack={(no) => { setTrackOrderNo(no); setTrackPhone(undefined); setView('order-track', { orderNo: no }); }} />}
        {view === 'account' && <CustomerAccount onBack={goBack} onApply={() => handleRegisterClick()} />}
        {view === 'order-track' && <OrderTrackPage key={`${trackOrderNo}-${trackPhone}`} initialOrderNo={trackOrderNo} initialPhone={trackPhone} onBack={goBack} />}
      </main>

      <Footer onNavigate={handleNavigate} />
      <FloatingWhatsApp />
      <VirtualAssistant
        onApply={(p) => handleRegisterClick(p)}
        onCheckout={() => setView('checkout')}
        onTrackOrder={(no, phone) => { setTrackOrderNo(no || undefined); setTrackPhone(phone); setView('order-track', { orderNo: no || undefined }); }}
        onTrackCredit={(no, phone) => { setTrackAppNo(no || undefined); setTrackPhone(phone); setView('credit-track', { appNo: no || undefined }); }}
      />
    </div>
  );
}

export default App;