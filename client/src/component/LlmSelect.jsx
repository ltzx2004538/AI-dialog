import { useTranslation } from '../translation/index.jsx';

// llms: [{ id, provider, model }] from /api/llms. className is added after llm-select (e.g. a compact one in the chat header).
export default function LlmSelect({ llms, value, onChange, className }) {
  const { t } = useTranslation();
  const multipleProviders = new Set(llms.map((l) => l.provider)).size > 1;
  let classes = 'llm-select';
  if (className) classes += ` ${className}`;

  if (llms.length === 0) {
    return (
      <select className={classes} aria-label={t('llm.label')} disabled>
        <option>{t('llm.none')}</option>
      </select>
    );
  }

  return (
    <select className={classes} aria-label={t('llm.label')} title={t('llm.label')} value={value} onChange={(e) => onChange(e.target.value)}>
      {llms.map((llm) => (
        <option key={llm.id} value={llm.id}>
          {multipleProviders ? `${llm.provider} · ${llm.model}` : llm.model}
        </option>
      ))}
    </select>
  );
}
