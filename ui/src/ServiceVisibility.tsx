import {useEffect} from "react";
import {createPortal} from "react-dom";
import {Check, RotateCcw, X} from "lucide-react";
import type {ServiceCategoryVisual} from "./services";
import {t} from "./language";

interface GridProps {
  categories: readonly ServiceCategoryVisual[];
  disabled: readonly string[];
  onChange: (next: string[]) => void;
  busy?: boolean;
}

/** Сетка переключателей сервисов. Последний включённый сервис выключить нельзя. */
export function ServiceVisibilityGrid({categories, disabled, onChange, busy = false}: GridProps) {
  const disabledSet = new Set(disabled);
  const enabledCount = categories.reduce((count, item) => count + (disabledSet.has(item.id) ? 0 : 1), 0);
  function toggle(id: string) {
    const enabled = !disabledSet.has(id);
    if (enabled && enabledCount <= 1) return;
    const next = new Set(disabledSet);
    if (enabled) next.add(id); else next.delete(id);
    onChange(categories.filter((item) => next.has(item.id)).map((item) => item.id));
  }
  return <div className="svc-grid">
    {categories.map((service) => {
      const enabled = !disabledSet.has(service.id);
      const lastEnabled = enabled && enabledCount <= 1;
      const Icon = service.icon;
      return <label key={service.id} className={`svc-item${enabled ? "" : " off"}`} title={service.description}>
        <span className="svc-ico"><Icon size={15} strokeWidth={1.9} aria-hidden /></span>
        <span className="svc-meta"><b>{service.label}</b><small>{service.description}</small></span>
        <input type="checkbox" checked={enabled} disabled={busy || lastEnabled} onChange={() => toggle(service.id)}
          aria-label={`${service.label}: ${enabled ? t("включён", "enabled") : t("выключен", "disabled")}`} />
      </label>;
    })}
  </div>;
}

interface ModalProps {
  open: boolean;
  categories: readonly ServiceCategoryVisual[];
  disabled: readonly string[];
  busy: boolean;
  onChange: (next: string[]) => void;
  onClose: () => void;
}

export function ServicesModal({open, categories, disabled, busy, onChange, onClose}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const disabledSet = new Set(disabled);
  const enabledCount = categories.filter((item) => !disabledSet.has(item.id)).length;
  return createPortal(
    <div className="svc-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="svc-modal" role="dialog" aria-modal="true" aria-labelledby="services-modal-title">
        <div className="svc-head">
          <div>
            <h2 id="services-modal-title">{t("Сервисы на главной", "Services on the home page")}</h2>
            <p>{t(`Включено ${enabledCount} из ${categories.length}. Выключенные скрыты из проверок, а их трафик идёт напрямую — без PhantomZaiq.`,
              `Enabled ${enabledCount} of ${categories.length}. Disabled services are hidden from checks and go directly, without PhantomZaiq.`)}</p>
          </div>
          <button type="button" className="winbtn" aria-label={t("Закрыть окно сервисов", "Close services window")} onClick={onClose}><X size={16} aria-hidden /></button>
        </div>
        <div className="svc-body">
          <ServiceVisibilityGrid categories={categories} disabled={disabled} onChange={onChange} busy={busy} />
        </div>
        <div className="svc-foot">
          <button type="button" className="pz-btn" onClick={() => onChange([])} disabled={busy || disabled.length === 0}>
            <RotateCcw size={14} aria-hidden />{t("Включить все", "Enable all")}
          </button>
          <button type="button" className="pz-btn primary" onClick={onClose}><Check size={14} aria-hidden />{t("Готово", "Done")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
