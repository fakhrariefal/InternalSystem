import * as React from 'react';
import { useI18n } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { Button, type ButtonProps } from './primitives';

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  variant?: ButtonProps['variant'];
  disabled?: boolean;
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  primaryAction?: EmptyStateAction | React.ReactNode;
  secondaryAction?: EmptyStateAction | React.ReactNode;
  className?: string;
}

function isEmptyStateAction(value: unknown): value is EmptyStateAction {
  return (
    typeof value === 'object' &&
    value !== null &&
    !React.isValidElement(value) &&
    'label' in value &&
    'onClick' in value
  );
}

export function EmptyState({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  className,
}: EmptyStateProps) {
  const { tr } = useI18n();

  const resolvedTitle = title ?? tr('Belum Ada Data', 'No Records Found');
  const resolvedDescription =
    description ??
    tr(
      'Data yang Anda cari belum tersedia atau tidak sesuai dengan filter saat ini.',
      'There are no records available for the current view or filter.'
    );

  const renderAction = (
    action: EmptyStateAction | React.ReactNode | undefined,
    defaultVariant: ButtonProps['variant']
  ) => {
    if (!action) return null;
    if (isEmptyStateAction(action)) {
      return (
        <Button
          type="button"
          size="sm"
          variant={action.variant ?? defaultVariant}
          onClick={action.onClick}
          disabled={action.disabled}
        >
          {action.icon}
          <span>{action.label}</span>
        </Button>
      );
    }
    return action;
  };

  return (
    <div
      role="status"
      aria-label={resolvedTitle}
      className={cn(
        'flex flex-col items-center justify-center text-center px-5 py-10 sm:py-12 rounded-xl border border-dashed border-slate-200/90 dark:border-white/[0.12] bg-gradient-to-b from-slate-50/70 to-white dark:from-[#111827]/70 dark:to-[#0F172A]/80',
        className
      )}
    >
      {icon && (
        <div
          aria-hidden="true"
          className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#BFD9EF]/80 dark:border-sky-400/20 bg-[#EBF3FA] dark:bg-sky-500/15 text-[#1B5E99] dark:text-sky-300 shadow-2xs"
        >
          {icon}
        </div>
      )}
      <h4 className="text-sm sm:text-[15px] font-bold tracking-tight text-[#0B1B3A] dark:text-slate-100">
        {resolvedTitle}
      </h4>
      {resolvedDescription && (
        <p className="mt-1.5 max-w-md text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
          {resolvedDescription}
        </p>
      )}
      {(primaryAction || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {renderAction(primaryAction, 'accent')}
          {renderAction(secondaryAction, 'outline')}
        </div>
      )}
    </div>
  );
}
