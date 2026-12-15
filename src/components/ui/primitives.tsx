import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0D1B35] disabled:pointer-events-none disabled:opacity-50 shrink-0 cursor-pointer active:scale-[0.99]',
  {
    variants: {
      variant: {
        default:
          'bg-[#0B1B3A] text-white hover:bg-[#13284F] dark:bg-[#1B5E99] dark:hover:bg-[#2371B8] shadow-xs',
        accent: 'bg-[#1B5E99] text-white hover:bg-[#154C7E] shadow-xs',
        gold: 'bg-[#D9AA32] text-[#0B1B3A] font-semibold hover:bg-[#C69722] shadow-xs',
        outline:
          'border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#112240] text-[#0B1B3A] dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-[#172C52] hover:border-slate-300 dark:hover:border-slate-600',
        ghost:
          'text-slate-700 dark:text-slate-200 hover:bg-[#EBF3FA] dark:hover:bg-white/10 hover:text-[#0B1B3A] dark:hover:text-white',
        destructive: 'bg-red-600 text-white hover:bg-red-700',
      },
      size: {
        default: 'min-h-[44px] md:min-h-[40px] px-4 py-2',
        sm: 'min-h-[40px] md:min-h-[34px] px-3 py-1.5 text-xs',
        lg: 'min-h-[48px] px-6 py-2.5',
        icon: 'h-11 w-11 md:h-9 md:w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'rounded-xl border border-slate-200/85 dark:border-slate-700/80 bg-white dark:bg-[#0D1B35] text-[#0B1B3A] dark:text-slate-100 shadow-[0_1px_2px_rgba(11,27,58,0.03)] overflow-hidden',
        className
      )}
      {...props}
    />
  )
);
Card.displayName = 'Card';

export const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'flex flex-col space-y-1 p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800',
      className
    )}
    {...props}
  />
));
CardHeader.displayName = 'CardHeader';

export const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      'text-sm sm:text-base font-semibold tracking-tight text-[#0B1B3A] dark:text-slate-100',
      className
    )}
    {...props}
  />
));
CardTitle.displayName = 'CardTitle';

export const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn('p-4 sm:p-5', className)} {...props} />
));
CardContent.displayName = 'CardContent';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    className={cn(
      'flex min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10213F] px-3 py-2 text-base md:text-sm text-[#0B1B3A] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:border-[#1B5E99] disabled:cursor-not-allowed disabled:opacity-50 transition-colors',
      className
    )}
    ref={ref}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(
      'flex min-h-[88px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10213F] px-3 py-2.5 text-base md:text-sm text-[#0B1B3A] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:border-[#1B5E99] disabled:cursor-not-allowed disabled:opacity-50 transition-colors',
      className
    )}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn('block text-xs font-semibold text-slate-700 dark:text-slate-300 leading-tight', className)}
    {...props}
  />
));
Label.displayName = 'Label';

export const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10213F] px-3 py-2 text-base md:text-sm text-[#0B1B3A] dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:border-[#1B5E99] disabled:cursor-not-allowed disabled:opacity-50 transition-colors',
      className
    )}
    {...props}
  >
    {children}
  </select>
));
NativeSelect.displayName = 'NativeSelect';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const dialogSizeClasses = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-4xl',
  '2xl': 'sm:max-w-5xl',
} as const;

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: keyof typeof dialogSizeClasses;
  structured?: boolean;
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, size, structured = false, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#0B1B3A]/65 backdrop-blur-[2px]" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed z-50 bg-white dark:bg-[#0D1B35] text-[#0B1B3A] dark:text-slate-100 border border-slate-200/90 dark:border-slate-700 shadow-2xl focus:outline-none',
        structured
          ? 'bottom-0 left-0 right-0 w-full max-h-[92dvh] rounded-t-2xl flex flex-col overflow-hidden p-0 sm:bottom-auto sm:left-[50%] sm:top-[50%] sm:right-auto sm:w-[95vw] sm:max-h-[88vh] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl'
          : 'bottom-0 left-0 right-0 w-full max-h-[92dvh] rounded-t-2xl overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:bottom-auto sm:left-[50%] sm:top-[50%] sm:right-auto sm:w-[95vw] sm:max-h-[90vh] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-xl sm:p-6',
        size ? dialogSizeClasses[size] : 'sm:max-w-2xl',
        className
      )}
      {...props}
    >
      {!structured && (
        <div
          className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto mb-3 sm:hidden"
          aria-hidden="true"
        />
      )}
      {children}
      <DialogPrimitive.Close
        aria-label="Tutup dialog"
        className="absolute right-3.5 top-3.5 sm:right-5 sm:top-4 min-h-[38px] min-w-[38px] sm:min-h-[34px] sm:min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-[#EBF3FA] dark:hover:bg-white/10 hover:text-[#0B1B3A] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] cursor-pointer z-10 transition-colors"
      >
        <X className="h-4 w-4" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({
  className,
  structured = false,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { structured?: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-col space-y-1',
        structured
          ? 'shrink-0 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-[#0D1B35] px-5 pt-4 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4 pr-14'
          : 'mb-4 pr-8',
        className
      )}
      {...props}
    />
  );
}

export function DialogBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5 space-y-5 bg-white dark:bg-[#0D1B35]',
        className
      )}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'shrink-0 border-t border-slate-200/85 dark:border-slate-800 bg-slate-50/95 dark:bg-[#09152B] px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        className
      )}
      {...props}
    />
  );
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      'text-base sm:text-lg font-bold tracking-tight text-[#0B1B3A] dark:text-slate-100',
      className
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export function MobileBottomSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent structured size="md">
        <div
          className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto mt-2.5 shrink-0 sm:hidden"
          aria-hidden="true"
        />
        <DialogHeader structured className="pt-2.5">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogBody className="space-y-4">{children}</DialogBody>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

export const Tabs = TabsPrimitive.Root;

export const TabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => {
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = React.useState(false);
  const [canScrollRight, setCanScrollRight] = React.useState(false);

  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      innerRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [ref]
  );

  const updateScrollIndicators = React.useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  React.useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    updateScrollIndicators();

    const onScroll = () => updateScrollIndicators();
    el.addEventListener('scroll', onScroll, { passive: true });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => updateScrollIndicators())
        : null;
    ro?.observe(el);

    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
  }, [updateScrollIndicators, props.children]);

  const scrollByDelta = (delta: number) => {
    innerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="relative max-w-full">
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByDelta(-160)}
          aria-label="Scroll tabs left"
          className="absolute left-0 top-0 bottom-[1px] z-10 flex items-center pl-0.5 pr-3 bg-gradient-to-r from-[#F4F7FB] via-[#F4F7FB]/90 to-transparent dark:from-[#060E1F] dark:via-[#060E1F]/90 text-[#0B1B3A] dark:text-slate-200 cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4 shrink-0" />
        </button>
      )}
      <TabsPrimitive.List
        ref={setRefs}
        className={cn(
          'flex flex-nowrap overflow-x-auto no-scrollbar max-w-full items-center gap-1 sm:gap-2 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-400',
          canScrollLeft && 'pl-6',
          canScrollRight && 'pr-6',
          className
        )}
        {...props}
      />
      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByDelta(160)}
          aria-label="Scroll tabs right"
          className="absolute right-0 top-0 bottom-[1px] z-10 flex items-center pr-0.5 pl-3 bg-gradient-to-l from-[#F4F7FB] via-[#F4F7FB]/90 to-transparent dark:from-[#060E1F] dark:via-[#060E1F]/90 text-[#0B1B3A] dark:text-slate-200 cursor-pointer"
        >
          <ChevronRight className="h-4 w-4 shrink-0" />
        </button>
      )}
    </div>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

export const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-2.5 min-h-[42px] md:min-h-[40px] text-xs sm:text-[13px] font-medium text-slate-600 dark:text-slate-400 border-b-2 border-transparent -mb-px transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] focus-visible:rounded-t-md hover:text-[#0B1B3A] dark:hover:text-slate-100 data-[state=active]:border-[#1B5E99] dark:data-[state=active]:border-[#D9AA32] data-[state=active]:text-[#0B1B3A] dark:data-[state=active]:text-white data-[state=active]:font-semibold cursor-pointer',
      className
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

export const TabsContent = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content ref={ref} className={cn('mt-4 focus:outline-none', className)} {...props} />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function resolveStatusTone(status: string): StatusTone {
  const normalized = (status || '').trim().toLowerCase();
  if (!normalized) return 'neutral';

  if (
    normalized === 'cancelled' ||
    normalized === 'rejected' ||
    normalized === 'dibatalkan' ||
    normalized === 'ditolak' ||
    normalized === 'void' ||
    normalized === 'expired' ||
    normalized === 'variance' ||
    normalized.includes('variance')
  ) {
    return 'danger';
  }

  if (
    normalized === 'overdue' ||
    normalized === 'pending approval' ||
    normalized === 'pending' ||
    normalized === 'low stock' ||
    normalized.startsWith('low stock') ||
    normalized.startsWith('stok menipis') ||
    normalized.startsWith('kritis') ||
    normalized === 'locked' ||
    normalized === 'menunggu approval' ||
    normalized === 'menunggu persetujuan'
  ) {
    return 'warning';
  }

  if (
    normalized === 'closed' ||
    normalized === 'paid' ||
    normalized === 'fully received' ||
    normalized === 'fully delivered' ||
    normalized === 'completed' ||
    normalized === 'matched' ||
    normalized === 'invoiced' ||
    normalized === 'lunas' ||
    normalized === 'selesai' ||
    normalized === 'aman' ||
    normalized === 'stok aman' ||
    normalized === 'in stock' ||
    normalized === 'accepted' ||
    normalized === 'converted' ||
    normalized === 'verified' ||
    normalized === 'terverifikasi'
  ) {
    return 'success';
  }

  if (
    normalized === 'submitted' ||
    normalized === 'in progress' ||
    normalized === 'partially received' ||
    normalized === 'partially delivered' ||
    normalized === 'partial' ||
    normalized === 'partial_gr' ||
    normalized === 'partial_do' ||
    normalized === 'approved by manager' ||
    normalized === 'ordered' ||
    normalized === 'confirmed' ||
    normalized === 'sent' ||
    normalized === 'diproses' ||
    normalized === 'non-stok' ||
    normalized === 'service / non-stok' ||
    normalized === 'service / non-stock'
  ) {
    return 'info';
  }

  if (
    normalized === 'draft' ||
    normalized === 'open' ||
    normalized === 'unpaid' ||
    normalized === 'belum dibayar'
  ) {
    return 'neutral';
  }

  return 'neutral';
}

export function StatusLabel({
  status,
  tone,
  className,
}: {
  status: string;
  tone?: StatusTone;
  className?: string;
}) {
  const resolvedTone = tone ?? resolveStatusTone(status);

  const toneClasses: Record<StatusTone, string> = {
    neutral:
      'text-slate-700 dark:text-slate-200 bg-slate-100/95 dark:bg-slate-800/80 border-slate-300/80 dark:border-slate-600',
    info:
      'text-[#114A7A] dark:text-sky-200 bg-[#EAF3FB] dark:bg-sky-950/60 border-[#9EC5E8] dark:border-sky-700/80',
    success:
      'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300/90 dark:border-emerald-700/80',
    warning:
      'text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700/80',
    danger:
      'text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/60 border-red-300/90 dark:border-red-700/80',
  };

  const dotClasses: Record<StatusTone, string> = {
    neutral: 'bg-slate-500 dark:bg-slate-400',
    info: 'bg-[#1B5E99] dark:bg-sky-400',
    success: 'bg-emerald-600 dark:bg-emerald-400',
    warning: 'bg-amber-600 dark:bg-amber-400',
    danger: 'bg-red-600 dark:bg-red-400',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold leading-none tracking-[0.01em] border whitespace-nowrap shrink-0',
        toneClasses[resolvedTone],
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotClasses[resolvedTone])}
      />
      <span>{status}</span>
    </span>
  );
}
