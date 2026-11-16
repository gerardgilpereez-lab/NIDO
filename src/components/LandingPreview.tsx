import { getTranslations } from 'next-intl/server';

// «Así se ve»: maqueta con datos inventados (no sale de la base de datos). Se adapta al idioma y al modo oscuro.
export default async function LandingPreview() {
  const t = await getTranslations('landing.preview');
  const tasks = ['task1', 'task2'] as const;
  return (
    <section className="card" aria-labelledby="preview-title">
      <h2 id="preview-title">{t('title')}</h2>
      <p className="preview-note">{t('note')}</p>
      <div className="preview-grid">
        <div className="preview-card">
          <h3>{t('todayTitle')}</h3>
          <p className="preview-row"><span className="preview-dot" aria-hidden="true" /><span><strong>{t('event1')}</strong><br /><small>{t('event1When')}</small></span></p>
          {tasks.map((k) => (
            <p key={k} className="preview-row"><span className="preview-check" aria-hidden="true" /><span><strong>{t(k)}</strong><br /><small>{t(`${k}Who`)}</small></span></p>
          ))}
        </div>
        <div className="preview-card">
          <h3>{t('careTitle')}</h3>
          <p className="preview-row"><span className="preview-dot med" aria-hidden="true" /><span><strong>{t('med')}</strong><br /><small>{t('medWhen')}</small></span></p>
          <p><span className="badge warn">{t('medStock')}</span></p>
          <h3>{t('shopTitle')}</h3>
          <p className="preview-row"><span className="preview-check" aria-hidden="true" /><span>{t('shop1')}</span></p>
          <p className="preview-row"><span className="preview-check done" aria-hidden="true" /><span><s>{t('shop2')}</s></span></p>
        </div>
      </div>
    </section>
  );
}
