// MiniReact 는 React Aria 를 못 그린다. 그 시험에서만 공용 찾기 칸 대신 쓰는 대역이다.
export function SearchField({
  value,
  onChange,
  clearLabel,
  maxLength,
  placeholder,
  "aria-label": label,
}: {
  value?: string;
  onChange?: (value: string) => void;
  clearLabel?: string;
  maxLength?: number;
  placeholder?: string;
  "aria-label"?: string;
}) {
  return (
    <>
      <input aria-label={label} placeholder={placeholder} maxLength={maxLength} value={value ?? ""} onChange={(e) => onChange?.(e.target.value)} />
      <button type="button" aria-label={clearLabel} onClick={() => onChange?.("")} />
    </>
  );
}
