// 시험 전용 — `test-kit` 이 못 푸는 고르기 부품(react-aria)을 누를 수 있는 단추로 바꾼다. 모양은 진짜 부품으로 따로 잰다.
//   vi.mock("@wedly/ui-shared/design/radio", async () => (await import("../kit/design.stub")).radio);
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

interface Choice {
  checked?: boolean;
  pick?: () => void;
}
type Kid = ReactElement<Choice & { value?: string; id?: string }>;

/** 안쪽 후보마다 골랐는지와 누르면 할 일을 넣어 준다. */
const link = (children: ReactNode, at: (kid: Kid) => boolean, pick: (kid: Kid) => void): ReactNode =>
  Children.map(children, (child) => {
    const kid = child as Kid;
    return cloneElement(kid, { checked: at(kid), pick: () => pick(kid) });
  });

export const radio = {
  RadioGroup: ({ children, value, onChange, "aria-label": label }: { children: ReactNode; value: string; onChange: (value: string) => void; "aria-label"?: string }) => (
    <div role="radiogroup" aria-label={label}>
      {link(
        children,
        (kid) => kid.props.value === value,
        (kid) => onChange(kid.props.value ?? ""),
      )}
    </div>
  ),
};

export const radioCard = {
  RadioCard: ({ title, description, checked, pick }: Choice & { value: string; title: string; description?: string }) => (
    <button type="button" role="radio" aria-checked={checked} onClick={pick}>
      {title}
      {description && ` — ${description}`}
    </button>
  ),
};

export const checkboxCard = {
  CheckboxCard: ({ isSelected, isDisabled, onChange, title, description }: { isSelected: boolean; isDisabled?: boolean; onChange: (on: boolean) => void; title: string; description?: string }) => (
    <button type="button" role="checkbox" aria-checked={isSelected} disabled={isDisabled} onClick={() => onChange(!isSelected)}>
      {title}
      {description && ` — ${description}`}
    </button>
  ),
};

export const segmented = {
  SegmentedControl: ({
    children,
    selectedKeys,
    onSelectionChange,
    "aria-label": label,
  }: {
    children: ReactNode;
    selectedKeys: ReadonlySet<string>;
    onSelectionChange: (keys: ReadonlySet<string>) => void;
    "aria-label"?: string;
  }) => (
    <div role="radiogroup" aria-label={label}>
      {link(
        children,
        (kid) => selectedKeys.has(kid.props.id ?? ""),
        (kid) => onSelectionChange(new Set([kid.props.id ?? ""])),
      )}
    </div>
  ),
  SegmentedControlItem: ({ children, checked, pick }: Choice & { id: string; children: ReactNode }) => (
    <button type="button" role="radio" aria-checked={checked} onClick={pick}>
      {children}
    </button>
  ),
};

export const progress = {
  ProgressBar: ({ value, minValue = 0, maxValue = 100, label, "aria-label": aria }: { value: number; minValue?: number; maxValue?: number; label?: string; "aria-label"?: string }) => (
    <div role="progressbar" aria-label={aria ?? label} aria-valuenow={value} aria-valuemin={minValue} aria-valuemax={maxValue}>
      {label}
    </div>
  ),
  ProgressTrack: ({ percentage }: { percentage: number }) => <div data-progress-track={percentage} />,
};

export const select = {
  Select: ({
    children,
    selectedKey,
    onSelectionChange,
    "aria-label": label,
  }: {
    children: ReactNode;
    selectedKey?: string;
    onSelectionChange?: (key: string) => void;
    "aria-label"?: string;
  }) => (
    <div role="combobox" aria-label={label} data-selected={selectedKey}>
      {link(
        children,
        (kid) => kid.props.id === selectedKey,
        (kid) => onSelectionChange?.(kid.props.id ?? ""),
      )}
    </div>
  ),
  SelectItem: ({ children, checked, pick }: Choice & { id: string; children: ReactNode }) => (
    <button type="button" role="option" aria-selected={checked} onClick={pick}>
      {children}
    </button>
  ),
};

interface InputHeld {
  value?: string;
  onChange?: (value: string) => void;
}

export const input = {
  TextField: ({ value, onChange, children }: InputHeld & { children?: ReactNode }) => (
    <div>{Children.map(children, (child) => (isValidElement(child) ? cloneElement(child as ReactElement<InputHeld>, { value, onChange }) : child))}</div>
  ),
  Label: ({ children }: { children?: ReactNode }) => <label>{children}</label>,
  InputBase: ({ value, onChange, type }: InputHeld & { type?: string }) => <input type={type} value={value} onChange={(event) => onChange?.(event.target.value)} />,
};
