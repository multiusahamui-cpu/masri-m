import React, { useEffect } from 'react';
import { ArrowLeft, Tag } from 'lucide-react';
import { useLocale } from '../../lib/i18n';
import { ContactSection, Faq, Policies, Promises, ServiceStrip } from './SiteSections';
import { HomeBanners } from '../HomeBanners';
import { ProductShowcase } from '../ProductShowcase';
import type { ApplyPrefill } from '../credit/ApplyForm';

const Back: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useLocale();
  return <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-masri-primary hover:underline"><ArrowLeft className="w-4 h-4" />{t('common.back')}</button>;
};

/** Halaman Layanan & Bantuan: janji layanan, jam & kontak, cabang, kebijakan, semua FAQ. */
export const ServicePage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useLocale();
  useEffect(() => { window.scrollTo({ top: 0 }); }, []);
  return (
    <div className="pt-20">
      <ServiceStrip />
      <div className="max-w-6xl mx-auto px-4 pt-8"><Back onBack={onBack} />
        <h1 className="text-3xl md:text-5xl font-bold text-masri-dark dark:text-white mt-4">{t('site.serviceTitle')}</h1>
        <p className="text-lg text-slate-600 dark:text-slate-400 mt-2">{t('site.serviceLead')}</p>
      </div>
      <Promises />
      <ContactSection />
      <Policies />
      <Faq />
    </div>
  );
};

/** Halaman Promo: banner kampanye aktif + produk unggulan (diatur tim Marketing). */
export const PromoPage: React.FC<{ onBack: () => void; onApply: (p: ApplyPrefill) => void; onCheckout: () => void }> = ({ onBack, onApply, onCheckout }) => {
  const { t } = useLocale();
  useEffect(() => { window.scrollTo({ top: 0 }); }, []);
  return (
    <div className="pt-20">
      <div className="max-w-7xl mx-auto px-4 pt-8"><Back onBack={onBack} />
        <h1 className="text-3xl md:text-5xl font-bold text-masri-dark dark:text-white mt-4 flex items-center gap-3"><Tag className="w-8 h-8 text-masri-gold" />{t('site.promoTitle')}</h1>
        <p className="text-lg text-slate-600 dark:text-slate-400 mt-2">{t('site.promoLead')}</p>
      </div>
      <HomeBanners />
      <ProductShowcase featuredOnly sectionId="promo-products" title={t('site.promoProducts')} lead={t('site.promoProductsLead')} onApply={onApply} onCheckout={onCheckout} />
    </div>
  );
};
