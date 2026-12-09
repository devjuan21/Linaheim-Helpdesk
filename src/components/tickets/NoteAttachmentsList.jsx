import React, { useEffect, useState } from 'react';
import {
  Eye,
  Download,
  FileText,
  FileSpreadsheet,
  FileImage,
  FileCode,
  File,
  Loader2,
  X,
  ExternalLink,
  AlertCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getAuthorizedAttachmentPreviewUrl,
  downloadAttachment,
} from '../../services/ticketService';
import { useToast } from '../../context/useToast';

function getFileVisuals(fileName, mimeType = '') {
  const ext = (fileName || '').slice(((fileName.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)
  ) {
    return {
      icon: FileImage,
      badge: (ext || 'IMG').toUpperCase(),
      badgeClass: 'bg-indigo-100 text-indigo-800',
      iconClass: 'text-indigo-600 bg-indigo-50 border-indigo-200',
      canPreview: true,
      previewType: 'image',
    };
  }

  if (mime === 'application/pdf' || ext === 'pdf') {
    return {
      icon: FileText,
      badge: 'PDF',
      badgeClass: 'bg-rose-100 text-rose-800',
      iconClass: 'text-rose-600 bg-rose-50 border-rose-200',
      canPreview: true,
      previewType: 'pdf',
    };
  }

  if (
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    ['xls', 'xlsx', 'csv'].includes(ext)
  ) {
    return {
      icon: FileSpreadsheet,
      badge: (ext || 'XLS').toUpperCase(),
      badgeClass: 'bg-emerald-100 text-emerald-800',
      iconClass: 'text-emerald-600 bg-emerald-50 border-emerald-200',
      canPreview: false,
      previewType: 'download',
    };
  }

  if (
    mime.includes('word') ||
    mime.includes('document') ||
    ['doc', 'docx'].includes(ext)
  ) {
    return {
      icon: FileText,
      badge: (ext || 'DOC').toUpperCase(),
      badgeClass: 'bg-blue-100 text-blue-800',
      iconClass: 'text-blue-600 bg-blue-50 border-blue-200',
      canPreview: false,
      previewType: 'download',
    };
  }

  if (mime.startsWith('text/') || ['txt', 'log', 'json'].includes(ext)) {
    return {
      icon: FileCode,
      badge: (ext || 'TXT').toUpperCase(),
      badgeClass: 'bg-purple-100 text-purple-800',
      iconClass: 'text-purple-600 bg-purple-50 border-purple-200',
      canPreview: true,
      previewType: 'text',
    };
  }

  return {
    icon: File,
    badge: (ext || 'FILE').toUpperCase(),
    badgeClass: 'bg-gray-100 text-gray-800',
    iconClass: 'text-gray-600 bg-gray-50 border-gray-200',
    canPreview: false,
    previewType: 'download',
  };
}

export function formatAttachmentSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function NoteAttachmentItem({ attachment, onPreview }) {
  const { toast } = useToast();
  const visuals = getFileVisuals(attachment.file_name, attachment.mime_type);
  const Icon = visuals.icon;
  const isImage = visuals.previewType === 'image';

  const [thumbUrl, setThumbUrl] = useState(null);
  const [thumbLoading, setThumbLoading] = useState(Boolean(isImage && attachment.storage_path));
  const [thumbError, setThumbError] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    let createdObjectUrl = null;

    if (!isImage || !attachment.storage_path) {
      setThumbLoading(false);
      return undefined;
    }

    setThumbLoading(true);
    setThumbError(false);
    getAuthorizedAttachmentPreviewUrl(attachment).then(({ url, isObjectUrl, error }) => {
      if (!active) {
        if (isObjectUrl && url) URL.revokeObjectURL(url);
        return;
      }
      if (error || !url) {
        setThumbError(true);
      } else {
        if (isObjectUrl) createdObjectUrl = url;
        setThumbUrl(url);
      }
      setThumbLoading(false);
    });

    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [isImage, attachment]);

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      await downloadAttachment(attachment);
      toast.success(`Downloaded "${attachment.file_name}"`, 2500);
    } catch (err) {
      toast.error(err?.message || 'Failed to download attachment.', 4000);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-md bg-white border border-gray-200/90">
      <div className="flex items-center gap-2.5 min-w-0">
        {isImage && thumbLoading ? (
          <div className="w-11 h-11 rounded border border-gray-200 bg-gray-50 flex items-center justify-center shrink-0">
            <Loader2 className="w-4 h-4 animate-spin text-gray-400" aria-hidden="true" />
          </div>
        ) : isImage && thumbUrl && !thumbError ? (
          <button
            type="button"
            onClick={() => onPreview(attachment, visuals, thumbUrl)}
            className="w-11 h-11 rounded border border-gray-200 overflow-hidden bg-gray-100 shrink-0 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24]"
            title={`Preview ${attachment.file_name}`}
          >
            <img
              src={thumbUrl}
              alt={attachment.file_name}
              onError={() => setThumbError(true)}
              className="w-full h-full object-cover"
            />
          </button>
        ) : (
          <div className={`w-9 h-9 rounded border flex items-center justify-center shrink-0 ${visuals.iconClass}`}>
            <Icon className="w-4 h-4" aria-hidden="true" />
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-semibold text-gray-900 truncate" title={attachment.file_name}>
              {attachment.file_name}
            </span>
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${visuals.badgeClass}`}>
              {visuals.badge}
            </span>
          </div>
          <div className="text-[11px] text-gray-500 tabular-nums">
            {formatAttachmentSize(attachment.file_size_bytes)}
            {thumbError && (
              <span className="text-red-600 ml-1.5">• Preview unavailable</span>
            )}
            {!visuals.canPreview && (
              <span className="text-gray-400 ml-1.5">• Download to view</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
        {visuals.canPreview && (
          <button
            type="button"
            onClick={() => onPreview(attachment, visuals, thumbUrl)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-200 bg-white text-[11px] font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            <Eye className="w-3 h-3" aria-hidden="true" />
            <span>Preview</span>
          </button>
        )}
        <button
          type="button"
          disabled={isDownloading}
          onClick={handleDownload}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-900 text-white text-[11px] font-medium hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
        >
          {isDownloading ? (
            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="w-3 h-3" aria-hidden="true" />
          )}
          <span>Download</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Renders attachments linked to a specific ticket message / internal work note,
 * using authorized short-lived signed URLs for thumbnails, previews, and downloads.
 */
export default function NoteAttachmentsList({ attachments = [], compact = false }) {
  const { toast } = useToast();
  const [isZoomed, setIsZoomed] = useState(false);
  const [previewState, setPreviewState] = useState({
    isOpen: false,
    attachment: null,
    visuals: null,
    url: null,
    isObjectUrl: false,
    isLoading: false,
    error: null,
  });

  if (!attachments || attachments.length === 0) return null;

  const handleOpenPreview = async (attachment, visuals, preloadedUrl = null) => {
    setIsZoomed(false);
    setPreviewState({
      isOpen: true,
      attachment,
      visuals,
      url: preloadedUrl,
      isObjectUrl: false,
      isLoading: !preloadedUrl,
      error: null,
    });

    if (!preloadedUrl) {
      const { url, isObjectUrl, error } = await getAuthorizedAttachmentPreviewUrl(attachment);
      setPreviewState((prev) => ({
        ...prev,
        url,
        isObjectUrl,
        isLoading: false,
        error: error || (!url ? 'Unable to load authorized preview.' : null),
      }));
    }
  };

  const closePreview = () => {
    if (previewState.isObjectUrl && previewState.url) {
      URL.revokeObjectURL(previewState.url);
    }
    setPreviewState({
      isOpen: false,
      attachment: null,
      visuals: null,
      url: null,
      isObjectUrl: false,
      isLoading: false,
      error: null,
    });
  };

  return (
    <div className={compact ? 'mt-2 space-y-1.5' : 'pt-2 mt-2 border-t border-black/10 space-y-1.5'}>
      {!compact && (
        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
          Attachments ({attachments.length})
        </div>
      )}
      <div className="space-y-1.5">
        {attachments.map((att) => (
          <NoteAttachmentItem
            key={att.id}
            attachment={att}
            onPreview={handleOpenPreview}
          />
        ))}
      </div>

      {/* Authorized Lightbox / Preview Modal */}
      {previewState.isOpen && previewState.attachment && (
        <div
          className="fixed inset-0 z-[60] bg-gray-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closePreview}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewState.attachment.file_name}`}
        >
          <div
            className="bg-white rounded-lg shadow-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-gray-900 truncate">
                  {previewState.attachment.file_name}
                </div>
                <div className="text-xs text-gray-500">
                  {formatAttachmentSize(previewState.attachment.file_size_bytes)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewState.visuals?.previewType === 'image' && previewState.url && (
                  <button
                    type="button"
                    onClick={() => setIsZoomed((z) => !z)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    {isZoomed ? (
                      <>
                        <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Fit</span>
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Actual Size</span>
                      </>
                    )}
                  </button>
                )}
                {previewState.url && (
                  <a
                    href={previewState.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await downloadAttachment(previewState.attachment);
                    } catch (err) {
                      toast.error(err?.message || 'Download failed.');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-gray-900 text-white text-xs font-medium hover:bg-gray-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close preview"
                  className="p-1.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-gray-100 p-4 flex items-center justify-center min-h-[260px]">
              {previewState.isLoading ? (
                <div className="flex items-center gap-2 text-xs text-gray-600">
                  <Loader2 className="w-4 h-4 animate-spin text-[#ed1c24]" aria-hidden="true" />
                  <span>Loading authorized preview...</span>
                </div>
              ) : previewState.error || !previewState.url ? (
                <div className="text-center space-y-2 text-xs text-red-600">
                  <AlertCircle className="w-6 h-6 mx-auto" aria-hidden="true" />
                  <p>{previewState.error || 'Preview unavailable.'}</p>
                </div>
              ) : previewState.visuals?.previewType === 'image' ? (
                <img
                  src={previewState.url}
                  alt={previewState.attachment.file_name}
                  onError={() =>
                    setPreviewState((prev) => ({
                      ...prev,
                      error: 'Unable to render image preview. The file may be missing from storage or corrupted.',
                    }))
                  }
                  className={
                    isZoomed
                      ? 'max-w-none rounded shadow-sm bg-white'
                      : 'max-w-full max-h-[70vh] object-contain rounded shadow-sm bg-white'
                  }
                />
              ) : (
                <iframe
                  src={previewState.url}
                  title={previewState.attachment.file_name}
                  className="w-full h-[65vh] bg-white rounded border border-gray-200"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
