import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Paperclip,
  Download,
  Eye,
  FileText,
  FileSpreadsheet,
  FileImage,
  FileCode,
  Archive,
  File,
  RefreshCw,
  AlertCircle,
  X,
  ExternalLink,
  Loader2,
  Trash2,
} from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import {
  fetchTicketAttachments,
  getAttachmentSignedUrl,
  downloadAttachment,
  deleteTicketAttachment,
} from '../../services/ticketService';
import { useToast } from '../../context/useToast';
import { useAuth } from '../../context/useAuth';
import { subscribeToTicketAttachments } from '../../services/realtimeService';

/**
 * Maps MIME types and file extensions to semantic visual icons and format badges.
 */
function getFileVisuals(fileName, mimeType = '') {
  const ext = (fileName || '').slice(((fileName.lastIndexOf('.') - 1) >>> 0) + 2).toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)
  ) {
    return {
      icon: FileImage,
      iconColor: 'text-indigo-600 bg-indigo-50 border-indigo-200',
      badge: (ext || 'IMG').toUpperCase(),
      badgeColor: 'bg-indigo-100 text-indigo-800',
      canPreview: true,
      previewType: 'image',
    };
  }

  if (mime === 'application/pdf' || ext === 'pdf') {
    return {
      icon: FileText,
      iconColor: 'text-rose-600 bg-rose-50 border-rose-200',
      badge: 'PDF',
      badgeColor: 'bg-rose-100 text-rose-800',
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
      iconColor: 'text-emerald-600 bg-emerald-50 border-emerald-200',
      badge: (ext || 'XLS').toUpperCase(),
      badgeColor: 'bg-emerald-100 text-emerald-800',
      canPreview: false,
      previewType: 'download',
    };
  }

  if (
    mime.includes('word') ||
    mime.includes('document') ||
    ['doc', 'docx', 'rtf'].includes(ext)
  ) {
    return {
      icon: FileText,
      iconColor: 'text-blue-600 bg-blue-50 border-blue-200',
      badge: (ext || 'DOC').toUpperCase(),
      badgeColor: 'bg-blue-100 text-blue-800',
      canPreview: false,
      previewType: 'download',
    };
  }

  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return {
      icon: Archive,
      iconColor: 'text-amber-600 bg-amber-50 border-amber-200',
      badge: (ext || 'ZIP').toUpperCase(),
      badgeColor: 'bg-amber-100 text-amber-800',
      canPreview: false,
      previewType: 'download',
    };
  }

  if (
    mime.startsWith('text/') ||
    ['txt', 'log', 'json', 'xml', 'html', 'js', 'css', 'sql'].includes(ext)
  ) {
    return {
      icon: FileCode,
      iconColor: 'text-purple-600 bg-purple-50 border-purple-200',
      badge: (ext || 'TXT').toUpperCase(),
      badgeColor: 'bg-purple-100 text-purple-800',
      canPreview: true,
      previewType: 'text',
    };
  }

  return {
    icon: File,
    iconColor: 'text-gray-600 bg-gray-50 border-gray-200',
    badge: (ext || 'FILE').toUpperCase(),
    badgeColor: 'bg-gray-100 text-gray-800',
    canPreview: false,
    previewType: 'download',
  };
}

/**
 * Formats byte size into human readable string.
 */
function formatFileSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Formats upload timestamp.
 */
function formatDateTime(isoString) {
  if (!isoString) return 'Date unknown';
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

/**
 * Dedicated Attachments Section
 * Placed directly below Problem Description and above Discussion & Work Notes.
 */
export default function TicketAttachmentsSection({
  ticketId,
  initialAttachments = null,
  ticketOnly = false,
  refreshTrigger = 0,
  className = '',
}) {
  const { toast } = useToast();
  const { profile, role } = useAuth();
  const [attachments, setAttachments] = useState(initialAttachments || []);
  const [isLoading, setIsLoading] = useState(!initialAttachments);
  const [loadError, setLoadError] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [previewModal, setPreviewModal] = useState({
    isOpen: false,
    url: null,
    attachment: null,
    isLoading: false,
  });

  const loadAttachments = useCallback(
    async ({ silent = false } = {}) => {
      if (!ticketId) return;
      if (!silent) {
        setIsLoading(true);
        setLoadError(null);
      }
      try {
        const { attachments: data, error } = await fetchTicketAttachments(ticketId);
        if (error) {
          if (!silent) setLoadError(error);
        } else {
          const list = data || [];
          setAttachments(ticketOnly ? list.filter((item) => !item.message_id) : list);
          setLoadError(null);
        }
      } catch (err) {
        if (!silent) {
          setLoadError(err.message || 'Failed to retrieve ticket attachments.');
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [ticketId, ticketOnly]
  );

  const loadAttachmentsRef = useRef(loadAttachments);
  useEffect(() => {
    loadAttachmentsRef.current = loadAttachments;
  }, [loadAttachments]);

  useEffect(() => {
    loadAttachments();
  }, [loadAttachments, refreshTrigger]);

  useEffect(() => {
    if (!ticketId) return undefined;
    const unsubscribe = subscribeToTicketAttachments(
      () => {
        loadAttachmentsRef.current({ silent: true });
      },
      { filter: `ticket_id=eq.${ticketId}`, debounceMs: 250 }
    );
    return () => unsubscribe();
  }, [ticketId]);

  const handleDownload = async (att) => {
    if (downloadingId === att.id) return;
    setDownloadingId(att.id);
    try {
      await downloadAttachment(att);
      toast.success(`Downloaded "${att.file_name}"`, 3000);
    } catch (err) {
      toast.error(err.message || 'Failed to download attachment. Please retry.', 4000);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (att) => {
    if (deletingId === att.id) return;
    setDeletingId(att.id);
    try {
      const res = await deleteTicketAttachment(att);
      if (res.success) {
        setAttachments((prev) => prev.filter((item) => item.id !== att.id));
        toast.success(`Deleted "${att.file_name}"`, 3000);
      } else {
        toast.error(res.error || 'Failed to delete attachment.', 4000);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to delete attachment.', 4000);
    } finally {
      setDeletingId(null);
    }
  };

  const handlePreview = async (att) => {
    const visuals = getFileVisuals(att.file_name, att.mime_type);
    if (!visuals.canPreview) {
      // Direct download if preview is not supported
      handleDownload(att);
      return;
    }

    setPreviewModal({
      isOpen: true,
      url: null,
      attachment: att,
      isLoading: true,
    });

    try {
      // Generate authorized signed URL (valid for 1 hour)
      const { signedUrl, error } = await getAttachmentSignedUrl(att.storage_path, 3600);
      if (error || !signedUrl) {
        throw new Error(error || 'Could not generate authorized preview link.');
      }

      if (visuals.previewType === 'pdf') {
        // Open PDF directly in new authorized browser window
        window.open(signedUrl, '_blank', 'noopener,noreferrer');
        setPreviewModal({ isOpen: false, url: null, attachment: null, isLoading: false });
      } else {
        setPreviewModal({
          isOpen: true,
          url: signedUrl,
          attachment: att,
          isLoading: false,
        });
      }
    } catch (err) {
      toast.error(err.message || 'Preview generation failed.', 4000);
      setPreviewModal({ isOpen: false, url: null, attachment: null, isLoading: false });
    }
  };

  const closePreviewModal = () => {
    setPreviewModal({ isOpen: false, url: null, attachment: null, isLoading: false });
  };

  return (
    <Card className={`p-5 space-y-4 ${className}`} aria-labelledby="attachments-section-title">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-100 pb-3">
        <h3
          id="attachments-section-title"
          className="text-xs font-bold text-gray-900 uppercase tracking-wider flex items-center gap-2"
        >
          <Paperclip className="w-4 h-4 text-gray-500" />
          <span>Attachments</span>
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 ml-1">
            {attachments.length}
          </span>
        </h3>

        {/* Refresh Action */}
        <button
          type="button"
          onClick={loadAttachments}
          disabled={isLoading}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-gray-900 transition-colors cursor-pointer disabled:opacity-50"
          title="Refresh attachments list"
          aria-label="Refresh attachments"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Loading State */}
      {isLoading && attachments.length === 0 && (
        <div className="py-8 flex flex-col items-center justify-center text-gray-400 space-y-2">
          <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
          <p className="text-xs">Loading attachments...</p>
        </div>
      )}

      {/* Error & Retry State */}
      {loadError && (
        <div className="p-4 bg-red-50/70 border border-red-200 rounded-lg flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <h4 className="text-xs font-bold text-red-900">Failed to load ticket attachments</h4>
            <p className="text-xs text-red-700 mt-0.5 break-words">{loadError}</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={loadAttachments}
            icon={RefreshCw}
            className="shrink-0 text-xs"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !loadError && attachments.length === 0 && (
        <div className="py-6 text-center text-gray-500 bg-gray-50/50 rounded-lg border border-dashed border-gray-200">
          <Paperclip className="w-6 h-6 text-gray-400 mx-auto mb-1.5 opacity-60" />
          <p className="text-xs font-medium text-gray-700">No attachments uploaded.</p>
          <p className="text-[11px] text-gray-400 mt-0.5">
            Files submitted with this ticket or conversation replies will appear here.
          </p>
        </div>
      )}

      {/* Attachment Records Listing */}
      {!loadError && attachments.length > 0 && (
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden bg-white">
          {attachments.map((att) => {
            const visuals = getFileVisuals(att.file_name, att.mime_type);
            const Icon = visuals.icon;
            const isDownloading = downloadingId === att.id;

            return (
              <li
                key={att.id || att.storage_path}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/75 transition-colors"
              >
                {/* File Information */}
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${visuals.iconColor}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p
                        className="text-xs font-bold text-gray-900 truncate max-w-full"
                        title={att.file_name}
                      >
                        {att.file_name}
                      </p>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded tracking-wide ${visuals.badgeColor}`}
                      >
                        {visuals.badge}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-1 flex-wrap">
                      <span>{formatFileSize(att.file_size_bytes)}</span>
                      <span>•</span>
                      <span>{formatDateTime(att.created_at)}</span>
                      {att.uploader && (
                        <>
                          <span>•</span>
                          <span className="text-gray-600">
                            Uploaded by {att.uploader.first_name} {att.uploader.last_name || ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions: Preview & Download */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {visuals.canPreview && (
                    <button
                      type="button"
                      onClick={() => handlePreview(att)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-100 border border-gray-200 rounded-md transition-colors cursor-pointer"
                      title={`Preview ${att.file_name}`}
                      aria-label={`Preview ${att.file_name}`}
                    >
                      <Eye className="w-3.5 h-3.5 text-gray-500" />
                      <span>Preview</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownload(att)}
                    disabled={isDownloading}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-gray-900 hover:bg-black rounded-md transition-colors cursor-pointer disabled:opacity-50"
                    title={`Download ${att.file_name}`}
                    aria-label={`Download ${att.file_name}`}
                  >
                    {isDownloading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-white" />
                    )}
                    <span>{isDownloading ? 'Downloading...' : 'Download'}</span>
                  </button>

                  {(role === 'super_admin' || role === 'admin' || (profile?.id && att.uploaded_by === profile.id)) && (
                    <button
                      type="button"
                      onClick={() => handleDelete(att)}
                      disabled={deletingId === att.id}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                      title={`Delete ${att.file_name}`}
                      aria-label={`Delete ${att.file_name}`}
                    >
                      {deletingId === att.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      )}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Image Preview Modal */}
      {previewModal.isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment Preview"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-200"
          onClick={closePreviewModal}
        >
          <div
            className="bg-white rounded-[8px] shadow-2xl max-w-3xl w-full overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <div className="flex items-center gap-2 min-w-0 pr-4">
                <FileImage className="w-4 h-4 text-indigo-600 shrink-0" />
                <h4 className="text-sm font-bold text-gray-900 truncate">
                  {previewModal.attachment?.file_name}
                </h4>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {previewModal.url && (
                  <a
                    href={previewModal.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 text-gray-500 hover:text-gray-900 rounded-md hover:bg-gray-200 transition-colors"
                    title="Open in new tab"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleDownload(previewModal.attachment)}
                  className="p-1.5 text-gray-500 hover:text-gray-900 rounded-md hover:bg-gray-200 transition-colors"
                  title="Download file"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="p-1.5 text-gray-500 hover:text-gray-900 rounded-md hover:bg-gray-200 transition-colors"
                  title="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body / Image Viewer */}
            <div className="p-4 overflow-auto flex items-center justify-center bg-gray-900 min-h-[300px]">
              {previewModal.isLoading ? (
                <div className="flex flex-col items-center gap-2 text-gray-400">
                  <Loader2 className="w-6 h-6 animate-spin text-white" />
                  <span className="text-xs text-white">Loading secure preview...</span>
                </div>
              ) : previewModal.url ? (
                <img
                  src={previewModal.url}
                  alt={previewModal.attachment?.file_name || 'Attachment Preview'}
                  className="max-h-[70vh] max-w-full object-contain rounded shadow"
                />
              ) : (
                <p className="text-xs text-gray-400">Failed to load preview image.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

