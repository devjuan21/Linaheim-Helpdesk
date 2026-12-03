import React, { useState, useEffect, useCallback } from 'react';
import { Save, CheckCircle2, AlertTriangle } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { fetchSystemSettings, updateSystemSetting } from '../../services/admin/adminService';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';

export default function AdminSystemSettings() {
  const { role } = useAuth();
  const isSuperAdmin = role === 'super_admin';

  const [settings, setSettings] = useState([]);
  const [formValues, setFormValues] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);

  useEffect(() => {
    async function load() {
      setIsLoading(true);
      try {
        const { data } = await fetchSystemSettings();
        if (data) {
          setSettings(data);
          const map = {};
          data.forEach((s) => {
            map[s.setting_key] = s.setting_value;
          });
          setFormValues(map);
        }
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const handleChange = (key, val) => {
    setFormValues((prev) => ({ ...prev, [key]: val }));
  };

  const hasUnsavedChanges = settings.some(
    (s) => formValues[s.setting_key] !== s.setting_value
  );

  const handleResetChanges = () => {
    const map = {};
    settings.forEach((s) => {
      map[s.setting_key] = s.setting_value;
    });
    setFormValues(map);
    toast.info('Unsaved setting changes reverted.');
  };

  const handleSaveAll = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const updatedKeys = [];
      for (const s of settings) {
        if (formValues[s.setting_key] !== s.setting_value) {
          const { error } = await updateSystemSetting(s.setting_key, formValues[s.setting_key]);
          if (error) {
            throw error;
          }
          updatedKeys.push(s.setting_key);
        }
      }
      if (updatedKeys.length === 0) {
        setFeedback({ type: 'info', message: 'No setting changes to save.' });
        return;
      }
      setSettings((prev) =>
        prev.map((s) =>
          updatedKeys.includes(s.setting_key)
            ? { ...s, setting_value: formValues[s.setting_key] }
            : s
        )
      );
      setFeedback({ type: 'success', message: 'System configurations saved successfully!' });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to save settings.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Settings List */}
      <form onSubmit={handleSaveAll} className="space-y-4">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-gray-500">Loading settings...</div>
        ) : (
          <Card className="p-5 divide-y divide-gray-100">
            <div className="pb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">System Preferences</h3>
                <p className="text-xs text-gray-500">Configure global parameters and operational defaults.</p>
              </div>
              <div className="flex items-center gap-2">
                {hasUnsavedChanges && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isSaving || isLoading}
                    onClick={handleResetChanges}
                  >
                    Reset
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  icon={Save}
                  disabled={isSaving || isLoading || !hasUnsavedChanges}
                >
                  {isSaving ? 'Saving...' : 'Save Configuration'}
                </Button>
              </div>
            </div>
            {settings.map((s) => {
              const isLockedForAdmin = !isSuperAdmin && s.setting_group === 'security';
              return (
                <div key={s.setting_key} className="py-4 first:pt-0 last:pb-0 grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-900 capitalize">
                        {s.setting_key.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                        {s.setting_group}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">{s.description || 'Global setting parameter.'}</p>
                  </div>

                  <div className="md:col-span-2">
                    <input
                      type="text"
                      disabled={isLockedForAdmin}
                      value={formValues[s.setting_key] ?? ''}
                      onChange={(e) => handleChange(s.setting_key, e.target.value)}
                      className={`w-full p-2 border border-gray-300 rounded-lg text-xs ${
                        isLockedForAdmin ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-gray-800'
                      }`}
                    />
                    {isLockedForAdmin && (
                      <span className="text-[11px] text-gray-400 italic block mt-1">
                        Locked to Super Administrator.
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </form>
    </div>
  );
}

