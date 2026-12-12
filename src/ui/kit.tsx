// UI kit: small shadcn-style components on Radix primitives.
import * as React from "react";
import * as DialogP from "@radix-ui/react-dialog";
import * as DropP from "@radix-ui/react-dropdown-menu";
import * as PopP from "@radix-ui/react-popover";
import * as SliderP from "@radix-ui/react-slider";
import * as SwitchP from "@radix-ui/react-switch";
import * as TabsP from "@radix-ui/react-tabs";
import * as TipP from "@radix-ui/react-tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { X } from "lucide-react";

export const cn = (...a: ClassValue[]) => twMerge(clsx(a));

// ------------------------------------------------------------------ button

const button = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40 disabled:pointer-events-none cursor-default select-none",
  {
    variants: {
      variant: {
        default: "bwidget text-fg border border-line",
        ghost: "text-muted hover:text-fg hover:bg-raised",
        primary: "bg-accent text-white hover:brightness-110 border border-[#2f5590] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]",
        honey: "bg-honey text-[#1d1405] hover:brightness-110 font-semibold border border-[#b98722]",
        danger: "bg-danger/15 text-danger hover:bg-danger/25 border border-danger/30",
        active: "bg-accent text-white border border-[#2f5590]",
      },
      size: { sm: "h-6 px-2 text-[11.5px]", md: "h-7 px-3 text-xs", lg: "h-8 px-4 text-[13px]", icon: "h-7 w-7", iconSm: "h-6 w-6" },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...p }, ref) => (
  <button ref={ref} className={cn(button({ variant, size }), className)} {...p} />
));
Button.displayName = "Button";

// ------------------------------------------------------------------ tooltip

export function Tip({ label, keys, side = "bottom", children }: { label: React.ReactNode; keys?: string; side?: "top" | "bottom" | "left" | "right"; children: React.ReactNode }) {
  return (
    <TipP.Root delayDuration={350}>
      <TipP.Trigger asChild>{children}</TipP.Trigger>
      <TipP.Portal>
        <TipP.Content side={side} sideOffset={6} className="anim-in z-50 rounded-[4px] border border-[#3d3d3d] bg-[#191919] px-2 py-1 text-[11.5px] text-fg shadow-xl">
          <span>{label}</span>
          {keys && <Kbd className="ml-2">{keys}</Kbd>}
        </TipP.Content>
      </TipP.Portal>
    </TipP.Root>
  );
}
export const TipProvider = TipP.Provider;

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return <kbd className={cn("rounded-[3px] border border-line bg-widget/60 px-1 py-px font-sans text-[10px] text-fg/80", className)}>{children}</kbd>;
}

// ------------------------------------------------------------------ inputs

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input
    ref={ref}
    className={cn("h-7 w-full rounded-[4px] border border-line bg-bg px-2.5 text-xs text-fg placeholder:text-faint outline-none focus:border-accent focus:bg-[#181818]", className)}
    {...p}
  />
));
Input.displayName = "Input";

export function NumberField({ value, onChange, min = -9999, max = 9999, step = 1, label, className, width = "w-14" }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string; className?: string; width?: string }) {
  const [txt, setTxt] = React.useState(String(value));
  React.useEffect(() => setTxt(String(value)), [value]);
  const commit = (s: string) => {
    const v = Number(s);
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
    else setTxt(String(value));
  };
  return (
    <label className={cn("flex items-center gap-1.5", className)}>
      {label && <span className="text-[11px] text-muted">{label}</span>}
      <div className="bwidget flex h-6 items-center rounded-[4px] border border-line">
        <button className="h-full px-1.5 text-muted hover:text-fg" onClick={() => onChange(Math.max(min, value - step))}>‹</button>
        <input
          className={cn("h-full bg-transparent text-center font-mono text-xs outline-none", width)}
          value={txt}
          onChange={(e) => setTxt(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commit((e.target as HTMLInputElement).value); e.stopPropagation(); }}
        />
        <button className="h-full px-1.5 text-muted hover:text-fg" onClick={() => onChange(Math.min(max, value + step))}>›</button>
      </div>
    </label>
  );
}

export function Slider({ value, onChange, min, max, step = 1, className }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; className?: string }) {
  return (
    <SliderP.Root className={cn("relative flex h-5 w-28 touch-none items-center", className)} value={[value]} min={min} max={max} step={step} onValueChange={(v) => onChange(v[0])}>
      <SliderP.Track className="relative h-1 grow rounded-full bg-line">
        <SliderP.Range className="absolute h-full rounded-full bg-accent" />
      </SliderP.Track>
      <SliderP.Thumb className="block h-3.5 w-3.5 rounded-full border-2 border-accent bg-fg shadow outline-none" />
    </SliderP.Root>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode }) {
  return (
    <label className="flex cursor-default items-center gap-2 text-xs text-muted">
      <SwitchP.Root checked={checked} onCheckedChange={onChange} className="relative h-4 w-7 rounded-full border border-line bg-widget transition-colors data-[state=checked]:bg-accent">
        <SwitchP.Thumb className="block h-2.5 w-2.5 translate-x-0.5 rounded-full bg-[#e5e5e5] transition-transform data-[state=checked]:translate-x-3.5" />
      </SwitchP.Root>
      {label}
    </label>
  );
}

/** Row of mutually exclusive buttons. */
export function Segmented<T extends string>({ value, onChange, items, size = "sm" }: { value: T; onChange: (v: T) => void; items: { v: T; label: React.ReactNode; tip?: string; keys?: string }[]; size?: "sm" | "xs" }) {
  return (
    <div className="flex overflow-hidden rounded-[4px] border border-line">
      {items.map((it) => {
        const btn = (
          <button
            key={it.v}
            onClick={() => onChange(it.v)}
            className={cn(
              "flex items-center gap-1 border-r border-line font-medium transition-colors last:border-r-0",
              size === "sm" ? "h-6 px-2 text-[11.5px]" : "h-5 px-1.5 text-[11px]",
              value === it.v ? "bg-accent text-white" : "bwidget text-fg/85 hover:text-fg",
            )}
          >
            {it.label}
          </button>
        );
        return it.tip ? <Tip key={it.v} label={it.tip} keys={it.keys}>{btn}</Tip> : btn;
      })}
    </div>
  );
}

export function Sep({ vertical = true }: { vertical?: boolean }) {
  return <div className={vertical ? "mx-1 h-4 w-px bg-line-2/60" : "my-1 h-px w-full bg-line"} />;
}

// ------------------------------------------------------------------ tabs

export const Tabs = TabsP.Root;
export function TabList({ children }: { children: React.ReactNode }) {
  return <TabsP.List className="flex gap-0.5 border-b border-line bg-panel-2 px-1.5">{children}</TabsP.List>;
}
export function Tab({ value, children }: { value: string; children: React.ReactNode }) {
  return (
    <TabsP.Trigger value={value} className="relative my-1 flex h-6 items-center gap-1.5 rounded-[4px] px-2 text-[11.5px] font-medium text-muted outline-none hover:bg-raised hover:text-fg data-[state=active]:bg-widget data-[state=active]:text-fg">
      {children}
    </TabsP.Trigger>
  );
}
export const TabPanel = ({ value, children, className }: { value: string; children: React.ReactNode; className?: string }) => (
  <TabsP.Content value={value} className={cn("min-h-0 flex-1 outline-none data-[state=inactive]:hidden", className)}>{children}</TabsP.Content>
);

// ------------------------------------------------------------------ dialog

export function Dialog({ open, onOpenChange, title, description, children, className }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <DialogP.Root open={open} onOpenChange={onOpenChange}>
      <DialogP.Portal>
        <DialogP.Overlay className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
        <DialogP.Content className={cn("anim-in fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[720px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[8px] border border-[#3d3d3d] bg-panel shadow-2xl outline-none", className)}>
          <div className="flex items-start justify-between rounded-t-[8px] border-b border-line bg-panel-2 px-5 py-3">
            <div>
              <DialogP.Title className="text-[15px] font-semibold">{title}</DialogP.Title>
              {description && <DialogP.Description className="mt-0.5 text-xs text-muted">{description}</DialogP.Description>}
            </div>
            <DialogP.Close asChild>
              <Button variant="ghost" size="iconSm"><X size={15} /></Button>
            </DialogP.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
        </DialogP.Content>
      </DialogP.Portal>
    </DialogP.Root>
  );
}

// ------------------------------------------------------------------ menus

export const Menu = DropP.Root;
export const MenuTrigger = DropP.Trigger;
export function MenuContent({ children, align = "start" }: { children: React.ReactNode; align?: "start" | "end" | "center" }) {
  return (
    <DropP.Portal>
      <DropP.Content align={align} sideOffset={4} className="anim-in z-50 min-w-[200px] rounded-[6px] border border-[#3d3d3d] bg-[#181818] p-1 shadow-2xl">
        {children}
      </DropP.Content>
    </DropP.Portal>
  );
}
export function MenuItem({ children, onSelect, keys, icon, disabled }: { children: React.ReactNode; onSelect?: () => void; keys?: string; icon?: React.ReactNode; disabled?: boolean }) {
  return (
    <DropP.Item disabled={disabled} onSelect={onSelect} className="group flex h-6 cursor-default items-center gap-2 rounded-[3px] px-2 text-xs text-fg outline-none data-[highlighted]:bg-accent data-[highlighted]:text-white data-[disabled]:opacity-40">
      <span className="flex w-4 justify-center text-muted group-data-[highlighted]:text-white">{icon}</span>
      <span className="flex-1">{children}</span>
      {keys && <span className="pl-4 text-[10.5px] text-faint group-data-[highlighted]:text-white/80">{keys}</span>}
    </DropP.Item>
  );
}
export const MenuSep = () => <DropP.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: React.ReactNode }) => <DropP.Label className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-faint">{children}</DropP.Label>;

export const Popover = PopP.Root;
export const PopoverTrigger = PopP.Trigger;
export function PopoverContent({ children, className, align = "end" }: { children: React.ReactNode; className?: string; align?: "start" | "end" | "center" }) {
  return (
    <PopP.Portal>
      <PopP.Content align={align} sideOffset={6} className={cn("anim-in z-50 w-72 rounded-[6px] border border-[#3d3d3d] bg-panel p-3 shadow-2xl outline-none", className)}>
        {children}
      </PopP.Content>
    </PopP.Portal>
  );
}
