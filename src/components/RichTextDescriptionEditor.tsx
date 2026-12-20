import {
  Bold,
  Heading,
  Italic,
  List,
  ListOrdered,
  Palette,
  RemoveFormatting,
  Underline,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { sanitizeRichHtml } from '../models/richTextSanitizer';

interface RichTextDescriptionEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

const BRAND_PALETTE = [
  { name: 'Navy Domestiq', color: '#0B1B3A' },
  { name: 'Biru Primer', color: '#1B5E99' },
  { name: 'Biru Aksen', color: '#0284C7' },
  { name: 'Hijau Sukses', color: '#10B981' },
  { name: 'Oranye Warning', color: '#D97706' },
  { name: 'Slate Default', color: '#475569' },
];

export function RichTextDescriptionEditor({
  value,
  onChange,
  placeholder = 'Tulis deskripsi produk lengkap (spesifikasi, fitur, aplikasi proyek)...',
  className = '',
  ariaLabel = 'Editor deskripsi produk kaya format',
}: RichTextDescriptionEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDirtyRef = useRef(false);
  const [showColorPicker, setShowColorPicker] = useState(false);

  onChangeRef.current = onChange;

  const flushChange = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!editorRef.current) return;
    isDirtyRef.current = false;
    const rawHtml = editorRef.current.innerHTML;
    const sanitized = sanitizeRichHtml(rawHtml);
    if (lastEmittedRef.current === sanitized) {
      return;
    }
    lastEmittedRef.current = sanitized;
    onChangeRef.current(sanitized);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (isDirtyRef.current) {
        flushChange();
      }
    };
  }, [flushChange]);

  useEffect(() => {
    if (!editorRef.current) return;
    const incoming = value || '';
    if (lastEmittedRef.current === incoming) {
      return;
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    isDirtyRef.current = false;
    const cleanValue = sanitizeRichHtml(incoming);
    if (editorRef.current.innerHTML !== cleanValue) {
      editorRef.current.innerHTML = cleanValue;
    }
    lastEmittedRef.current = cleanValue;
  }, [value]);

  const scheduleEmit = useCallback(() => {
    isDirtyRef.current = true;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      flushChange();
    }, 180);
  }, [flushChange]);

  const handleInput = () => {
    scheduleEmit();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const htmlData = e.clipboardData?.getData('text/html');
    if (htmlData && typeof document !== 'undefined') {
      e.preventDefault();
      const cleanedPaste = sanitizeRichHtml(htmlData);
      if (cleanedPaste) {
        document.execCommand('insertHTML', false, cleanedPaste);
      } else {
        const plain = e.clipboardData.getData('text/plain');
        if (plain) {
          document.execCommand('insertText', false, plain);
        }
      }
      scheduleEmit();
    }
  };

  const executeCommand = (command: string, arg: string | undefined = undefined) => {
    if (typeof document === 'undefined') return;
    editorRef.current?.focus();
    document.execCommand(command, false, arg);
    flushChange();
  };

  return (
    <div className={`border border-slate-200 dark:border-white/[0.1] rounded-xl overflow-hidden bg-white dark:bg-[#0F172A] shadow-sm flex flex-col ${className}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 p-2 bg-slate-50 dark:bg-[#111827] border-b border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300">
        <button
          type="button"
          onClick={() => executeCommand('bold')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Tebal (Ctrl+B)"
          aria-label="Tebal"
        >
          <Bold className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => executeCommand('italic')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Miring (Ctrl+I)"
          aria-label="Miring"
        >
          <Italic className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => executeCommand('underline')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Garis Bawah (Ctrl+U)"
          aria-label="Garis Bawah"
        >
          <Underline className="h-4 w-4" />
        </button>

        <div className="h-4 w-px bg-slate-300 dark:bg-white/[0.12] mx-1" />

        <button
          type="button"
          onClick={() => executeCommand('formatBlock', '<h3>')}
          className="px-2 py-1 text-xs font-bold rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] flex items-center gap-0.5 cursor-pointer"
          title="Judul Bagian (H3)"
        >
          <Heading className="h-3.5 w-3.5" />
          <span>H3</span>
        </button>

        <button
          type="button"
          onClick={() => executeCommand('formatBlock', '<h4>')}
          className="px-2 py-1 text-xs font-bold rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] flex items-center gap-0.5 cursor-pointer"
          title="Sub Judul (H4)"
        >
          <Heading className="h-3 w-3" />
          <span>H4</span>
        </button>

        <button
          type="button"
          onClick={() => executeCommand('formatBlock', '<p>')}
          className="px-2 py-1 text-xs rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Paragraf Normal"
        >
          Teks
        </button>

        <div className="h-4 w-px bg-slate-300 dark:bg-white/[0.12] mx-1" />

        <button
          type="button"
          onClick={() => executeCommand('insertUnorderedList')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Daftar Poin (Bullets)"
          aria-label="Daftar Poin"
        >
          <List className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => executeCommand('insertOrderedList')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] cursor-pointer"
          title="Daftar Angka (Numbering)"
          aria-label="Daftar Angka"
        >
          <ListOrdered className="h-4 w-4" />
        </button>

        <div className="h-4 w-px bg-slate-300 dark:bg-white/[0.12] mx-1" />

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowColorPicker((prev) => !prev)}
            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] flex items-center gap-1 cursor-pointer"
            title="Warna Teks"
            aria-label="Warna Teks"
          >
            <Palette className="h-4 w-4 text-[#1B5E99]" />
          </button>

          {showColorPicker && (
            <div className="absolute top-full left-0 mt-1 z-20 bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.12] rounded-lg shadow-lg p-2 flex gap-1.5">
              {BRAND_PALETTE.map((p) => (
                <button
                  key={p.color}
                  type="button"
                  onClick={() => {
                    executeCommand('foreColor', p.color);
                    setShowColorPicker(false);
                  }}
                  className="h-5 w-5 rounded-full border border-slate-300 dark:border-slate-600 hover:scale-110 transition cursor-pointer"
                  style={{ backgroundColor: p.color }}
                  title={p.name}
                  aria-label={`Pilih warna ${p.name}`}
                />
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => executeCommand('removeFormat')}
          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-white/[0.1] ml-auto cursor-pointer"
          title="Hapus Format"
          aria-label="Hapus Format"
        >
          <RemoveFormatting className="h-4 w-4 text-slate-400" />
        </button>
      </div>

      {/* Editable Area */}
      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        contentEditable
        onInput={handleInput}
        onPaste={handlePaste}
        onBlur={flushChange}
        className="p-3.5 min-h-[140px] max-h-[320px] overflow-y-auto text-xs leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-0 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 dark:empty:before:text-slate-500 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:text-[#0B1B3A] dark:[&_h3]:text-slate-100 [&_h3]:my-1 [&_h4]:text-xs [&_h4]:font-bold [&_h4]:text-[#1B5E99] dark:[&_h4]:text-sky-400 [&_h4]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5"
        data-placeholder={placeholder}
      />
    </div>
  );
}
