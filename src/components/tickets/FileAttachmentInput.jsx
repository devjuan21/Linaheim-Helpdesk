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
      // Validate extension
      if (!ATTACHMENT_CONFIG.supportedExtensions.includes(ext)) {
        errors.push(`"${file.name}": Unsupported format .${ext || 'unknown'}. Allowed: ${ATTACHMENT_CONFIG.supportedExtensions.join(', ').toUpperCase()}`);
        return;
      }
      // Validate file size (10 MB limit)
      if (file.size > ATTACHMENT_CONFIG.maxFileSize) {
        errors.push(`"${file.name}" exceeds the maximum file limit of ${ATTACHMENT_CONFIG.maxFileSizeLabel}. (${formatFileSize(file.size)})`);
        return;
      }
      // Check duplicate in current list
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
      // Reset input value so same file can be re-selected if removed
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

  return (
    <div className="space-y-3">
      {/* Dropzone */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`border-2 border-dashed rounded-[8px] p-6 text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] ${
          disabled
            ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-70'
            : isDragging
            ? 'border-[#ed1c24] bg-red-50/50'
            : 'border-gray-300 hover:border-gray-400 bg-gray-50/50 hover:bg-gray-50'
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

        <div className="flex flex-col items-center justify-center pointer-events-none">
          <div className="w-10 h-10 rounded-full bg-white shadow-xs border border-gray-200 flex items-center justify-center text-gray-500 mb-2">
            <UploadCloud className="w-5 h-5 text-gray-600" />
          </div>
          <p className="text-sm font-medium text-gray-700">
            <span className="text-[#ed1c24]">Click to upload</span> or drag and drop files
          </p>
          <p className="text-xs text-gray-500 mt-1">
            PNG, JPG, PDF, DOC, DOCX, XLS, XLSX, TXT, ZIP up to {ATTACHMENT_CONFIG.maxFileSizeLabel} each
          </p>
        </div>
      </div>

      {/* Validation Error Message */}
      {errorMessage && (
        <div className="flex items-start gap-2 p-3 text-xs bg-red-50 text-red-700 rounded-lg border border-red-200" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="leading-tight">{errorMessage}</span>
        </div>
      )}

      {/* Selected Files List */}
      {files.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-gray-700 uppercase tracking-wider">
            Selected Attachments ({files.length})
          </div>
          <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg bg-white overflow-hidden shadow-xs">
            {files.map((file, idx) => (
              <li
                key={`${file.name}-${idx}`}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-1.5 rounded-md bg-gray-100 text-gray-600 shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate text-xs sm:text-sm">
                      {file.name}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {formatFileSize(file.size)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveFile(idx);
                  }}
                  className="p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 active:scale-90 transition-all cursor-pointer"
                  title="Remove attachment"
                  aria-label={`Remove ${file.name}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
