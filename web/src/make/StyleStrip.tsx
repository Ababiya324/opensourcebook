import { useFormats } from "../app/context";
import { StyleThumb } from "./StylePicker";
import { styleList, styleOf } from "./styles";
import "./make.css";

export interface StyleStripProps {
  /** The picked style, or null for the shape's default. */
  value: string | null;
  onChange(id: string): void;
  /** The shape whose styles to show; the first with picture styles when left out. */
  format?: string;
  /** What the row is called for a screen reader; the style field's own label when left out. */
  label?: string;
  disabled?: boolean;
}

/**
 * Every style the engine serves as a small picture with its name, in one row
 * that wraps; the picked one is ringed. A press picks at once. The maker's own
 * pick has no picture and shows as a plain tile. Nothing when no style is offered.
 */
export function StyleStrip({ value, onChange, format, label, disabled }: StyleStripProps) {
  const list = styleList(useFormats(), format);
  if (!list) return null;
  const picked = styleOf(list, value)?.value;
  return (
    <div className="st-strip" role="radiogroup" aria-label={label ?? list.field.label}>
      {list.options.map((o) => {
        const on = o.value === picked;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} className={`st-tile${on ? " on" : ""}`} title={o.description} disabled={disabled} onClick={() => !on && onChange(o.value)}>
            <StyleThumb option={o} className="st-tile-thumb" />
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
