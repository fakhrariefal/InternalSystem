import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Heading3,
  Heading4,
  Palette,
  RotateCcw,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { sanitizeRichHtml } from '../models/richTextSanitizer';

interface RichTextDescriptionEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
}

const BRAND_TEXT_COLORS = [
  { label: 'Default / Gelap', color: '#0f172a' },
  { label: 'Navy Domestiq', color: '#1b5e99' },
  { label: 'Biru Korporat', color: '#2563eb' },
  { label: 'Amber / Emas', color: '#d97706' },
  { label: 'Emerald Hijau', color: '#059669' },
  { label: 'Merah Bata', color: '#dc2626' },
];

export function RichTextDescriptionEditor({
  value,
  onChange,
  placeholder = 'Tulis deskripsi produk yang informatif (Mendukung tebal, miring, subjudul, & daftar)...',
  className,
}: RichTextDescriptionEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [showColorPalette, setShowColorPalette] = useState(false);
  const isInternalChangeRef = useRef(false);

  useEffect(() => {
    if (!editorRef.current) return;
    const sanitized = sanitizeRichHtml(value);
    if (editorRef.current.innerHTML !== sanitized && !isInternalChangeRef.current) {
      editorRef.current.innerHTML = sanitized || '';
    }
    isInternalChangeRef.current = false;
  }, [value]);

  const executeCommand = (command: string, valueArg: string = '') => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, valueArg);
    handleInput();
  };

  const handleInput = () => {
    if (!editorRef.current) return;
    isInternalChangeRef.current = true;
    const raw = editorRef.current.innerHTML;
    const cleaned = sanitizeRichHtml(raw);
    onChange(cleaned);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    document.execCommand('insertText', false, text);
    handleInput();
  };

  return (
    <div
      className={cn(
        'w-full rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden focus-within:border-[#1B5E99] focus-within:ring-2 focus-within:ring-[#1B5E99]/15 transition-all',
        className
      )}
    >
      {/* MS-Word-like Toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-slate-700 select-none">
        <button
          type="button"
          onClick={() => executeCommand('formatBlock', '<h3>')}
          title="Subjudul H3"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <Heading3 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => executeCommand('formatBlock', '<h4>')}
          title="Subjudul H4"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <Heading4 className="h-4 w-4" />
        </button>
        <div className="h-4 w-px bg-slate-300 mx-1" />
        <button
          type="button"
          onClick={() => executeCommand('bold')}
          title="Tebal (Bold)"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors font-semibold"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => executeCommand('italic')}
          title="Miring (Italic)"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <Italic className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => executeCommand('underline')}
          title="Garis Bawah (Underline)"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <Underline className="h-4 w-4" />
        </button>
        <div className="h-4 w-px bg-slate-300 mx-1" />
        <button
          type="button"
          onClick={() => executeCommand('insertUnorderedList')}
          title="Daftar Bullet"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <List className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => executeCommand('insertOrderedList')}
          title="Daftar Angka"
          className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-600 transition-colors"
        >
          <ListOrdered className="h-4 w-4" />
        </button>
        <div className="h-4 w-px bg-slate-300 mx-1" />
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowColorPalette((p) => !p)}
            title="Warna Teks"
            className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-200/80 text-slate-600 text-xs font-medium transition-colors"
          >
            <Palette className="h-4 w-4 text-[#1B5E99]" />
            <span className="hidden sm:inline">Warna</span>
          </button>
          {showColorPalette && (
            <div className="absolute left-0 top-full mt-1.5 z-20 flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg w-48 animate-in fade-in zoom-in-95">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-1 pb-1">
                Pilih Warna Teks
              </div>
              {BRAND_TEXT_COLORS.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => {
                    executeCommand('foreColor', c.color);
                    setShowColorPalette(false);
                  }}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-100 text-xs text-slate-700 text-left transition-colors"
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-slate-200 shrink-0"
                    style={{ backgroundColor: c.color }}
                  />
                  <span className="truncate">{c.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="ml-auto">
          <button
            type="button"
            onClick={() => executeCommand('removeFormat')}
            title="Hapus Format (Clear Formatting)"
            className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-200/80 text-slate-500 text-xs transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Reset Format</span>
          </button>
        </div>
      </div>

      {/* Editable Content Body */}
      <div
        ref={editorRef}
        contentEditable
        onInput={handleInput}
        onBlur={handleInput}
        onPaste={handlePaste}
        data-placeholder={placeholder}
        className={cn(
          'min-h-[140px] max-h-[320px] overflow-y-auto px-4 py-3 text-sm text-slate-800 focus:outline-hidden prose prose-sm max-w-none',
          'empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 empty:before:pointer-events-none'
        )}
      />
    </div>
  );
}
