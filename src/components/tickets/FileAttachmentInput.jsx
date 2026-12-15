import React, { useState, useRef } from 'react';
import { UploadCloud, FileText, X, AlertCircle } from 'lucide-react';
import { ATTACHMENT_CONFIG } from '../../data/categories';

export default function FileAttachmentInput({
  files = [],
  onChange,
  disabled = false,
}) {
  const [errorMessage, setErrorMessage] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  const formatFileSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const getFileExtension = (filename) => {
    return filename.slice(((filename.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
  };

  const validateAndAddFiles = (selectedFiles) => {
    setErrorMessage(null);
    const newFiles = [...files];
    const errors = [];

    Array.from(selectedFiles).forEach((file) => {
      const ext = getFileExtension(file.name);
      if (!ATTACHMENT_CONFIG.supportedExtensions.includes(ext)) {
        errors.push(`"${file.name}": Unsupported format .${ext || 'unknown'}. Allowed: ${ATTACHMENT_CONFIG.supportedExtensions.join(', ').toUpperCase()}`);
        return;
      }
      if (file.size > ATTACHMENT_CONFIG.maxFileSize) {
        errors.push(`"${file.name}" exceeds the maximum file limit of ${ATTACHMENT_CONFIG.maxFileSizeLabel}. (${formatFileSize(file.size)})`);
        return;
      }
      const alreadyAdded = newFiles.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!alreadyAdded) {
        newFiles.push(file);
      }
    });

    if (errors.length > 0) {
      setErrorMessage(errors.join(' | '));
    }

    onChange(newFiles);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndAddFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (!disabled && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndAddFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (indexToRemove) => {
    const updated = files.filter((_, idx) => idx !== indexToRemove);
    onChange(updated);
  };

  const triggerFilePicker = () => {
    if (!disabled) fileInputRef.current?.click();
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Horizontal Upload Row */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={triggerFilePicker}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            triggerFilePicker();
          }
        }}
        className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 rounded-[6px] border border-dashed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] ${
          disabled
            ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-70'
            : isDragging
            ? 'border-[#ed1c24] bg-red-50/50 cursor-pointer'
            : 'border-gray-300 hover:border-gray-400 bg-white hover:bg-gray-50/60 cursor-pointer'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          disabled={disabled}
          accept={ATTACHMENT_CONFIG.acceptMimeString}
          onChange={handleFileChange}
          className="hidden"
          id="ticket-attachments-input"
        />

        <div className="flex items-center gap-3 min-w-0 pointer-events-none">
          <UploadCloud className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm text-gray-700 leading-snug">
              Drag and drop files here, or browse from your device
            </p>
            <p className="text-xs text-gray-500 mt-0.5 truncate">
              PNG, JPG, PDF, DOC, DOCX, XLS, XLSX, TXT, ZIP — up to {ATTACHMENT_CONFIG.maxFileSizeLabel} each
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center justify-center px-3 py-1.5 text-xs font-medium rounded-[6px] border border-gray-200 bg-white text-[#ed1c24] shrink-0 self-start sm:self-center pointer-events-none ${
            disabled ? 'opacity-60' : ''
          }`}
        >
          Browse Files
        </span>
      </div>

      {/* Validation Error Message */}
      {errorMessage && (
        <div
          className="flex items-start gap-2 px-3 py-2 text-xs bg-red-50 text-red-700 rounded-[6px] border border-red-200"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="leading-snug">{errorMessage}</span>
        </div>
      )}

      {/* Compact Selected Files List */}
      {files.length > 0 && (
        <ul
          aria-label={`Selected attachments (${files.length})`}
          className="divide-y divide-gray-200 border-t border-b border-gray-200"
        >
          {files.map((file, idx) => (
            <li
              key={`${file.name}-${idx}`}
              className="py-2 flex items-center justify-between gap-3 text-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                <span className="font-medium text-gray-900 truncate text-xs sm:text-sm">
                  {file.name}
                </span>
                <span className="text-xs text-gray-500 shrink-0 tabular-nums">
                  {formatFileSize(file.size)}
                </span>
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveFile(idx);
                }}
                className="p-1 rounded-[4px] text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                title="Remove attachment"
                aria-label={`Remove ${file.name}`}
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
