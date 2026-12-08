import React, { useState } from 'react';
import { CVProfile } from '../../../types/script';
import { storage } from '../../../utils/storage';
import { User, Briefcase, GraduationCap, Code2, HelpCircle, Save, Plus, Trash2, Check, Copy } from 'lucide-react';

interface CVProfileManagerProps {
  profiles: CVProfile[];
  onProfilesUpdated: () => void;
}

export const CVProfileManager: React.FC<CVProfileManagerProps> = ({ profiles, onProfilesUpdated }) => {
  const [selectedId, setSelectedId] = useState<string>(profiles[0]?.id || 'default-profile');
  const [activeSubTab, setActiveSubTab] = useState<'personal' | 'custom' | 'preview'>('personal');
  const [savedAlert, setSavedAlert] = useState(false);

  const activeProfile = profiles.find((p) => p.id === selectedId) || profiles[0];

  // Local state for editing active profile
  const [profileData, setProfileData] = useState<CVProfile>(activeProfile);

  // Sync if selected changes
  React.useEffect(() => {
    if (activeProfile) {
      setProfileData(JSON.parse(JSON.stringify(activeProfile)));
    }
  }, [selectedId, profiles]);

  if (!activeProfile) {
    return <div className="text-slate-400 p-8">No CV profiles loaded.</div>;
  }

  const handlePersonalChange = (field: keyof CVProfile['personal'], value: string) => {
    setProfileData((prev) => ({
      ...prev,
      personal: {
        ...prev.personal,
        [field]: value,
        fullName: field === 'firstName' || field === 'lastName'
          ? `${field === 'firstName' ? value : prev.personal.firstName} ${field === 'lastName' ? value : prev.personal.lastName}`.trim()
          : prev.personal.fullName,
      },
    }));
  };

  const handleCustomFieldChange = (key: string, value: string) => {
    setProfileData((prev) => ({
      ...prev,
      customFields: {
        ...prev.customFields,
        [key]: value,
      },
    }));
  };

  const handleRemoveCustomField = (key: string) => {
    setProfileData((prev) => {
      const next = { ...prev.customFields };
      delete next[key];
      return { ...prev, customFields: next };
    });
  };

  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');

  const handleAddCustomField = () => {
    if (!newKey.trim()) return;
    handleCustomFieldChange(newKey.trim(), newVal.trim());
    setNewKey('');
    setNewVal('');
  };

  const handleSave = async () => {
    await storage.saveCVProfile(profileData);
    onProfilesUpdated();
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2500);
  };

  return (
    <div className="flex flex-col h-full bg-transparent text-slate-900 dark:text-slate-100 min-w-0 max-w-5xl mx-auto">
      {/* Top Banner */}
      <div className="ui-view-header">
        <div>
          <h1 className="ui-view-title">
            <User className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>CV &amp; Form Autofill Profiles</span>
          </h1>
          <p className="ui-view-subtitle">
            Store structured personal details and custom application answers for instant form autofill.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          {savedAlert && (
            <span className="ui-badge-emerald py-1 px-2.5">
              <Check className="w-3.5 h-3.5" /> Saved
            </span>
          )}
          <button type="button" onClick={handleSave} className="ui-btn-primary">
            <Save className="w-3.5 h-3.5" />
            <span>Save Profile</span>
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="pt-3 pb-3 border-b border-slate-200 dark:border-slate-800 flex-shrink-0">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs gap-0.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('personal')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'personal'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Personal Info &amp; Links</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('custom')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'custom'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Application Questions</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('preview')}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'preview'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Script Usage Guide</span>
          </button>
        </div>
      </div>

      {/* Tab Contents */}
      <div className="flex-1 overflow-y-auto min-h-0 py-4 space-y-5 min-w-0">
        {activeSubTab === 'personal' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 ui-card p-5">
            <div>
              <label className="ui-label">First Name</label>
              <input
                type="text"
                value={profileData.personal.firstName}
                onChange={(e) => handlePersonalChange('firstName', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">Last Name</label>
              <input
                type="text"
                value={profileData.personal.lastName}
                onChange={(e) => handlePersonalChange('lastName', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">Email Address</label>
              <input
                type="email"
                value={profileData.personal.email}
                onChange={(e) => handlePersonalChange('email', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">Phone Number</label>
              <input
                type="tel"
                value={profileData.personal.phone}
                onChange={(e) => handlePersonalChange('phone', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">City</label>
              <input
                type="text"
                value={profileData.personal.city}
                onChange={(e) => handlePersonalChange('city', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">State / Province</label>
              <input
                type="text"
                value={profileData.personal.state}
                onChange={(e) => handlePersonalChange('state', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">Country</label>
              <input
                type="text"
                value={profileData.personal.country}
                onChange={(e) => handlePersonalChange('country', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">Postal / Zip Code</label>
              <input
                type="text"
                value={profileData.personal.postalCode}
                onChange={(e) => handlePersonalChange('postalCode', e.target.value)}
                className="ui-input"
              />
            </div>

            <div className="md:col-span-2">
              <label className="ui-label">Street Address</label>
              <input
                type="text"
                value={profileData.personal.address}
                onChange={(e) => handlePersonalChange('address', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">LinkedIn Profile URL</label>
              <input
                type="url"
                value={profileData.personal.linkedin}
                onChange={(e) => handlePersonalChange('linkedin', e.target.value)}
                className="ui-input"
              />
            </div>

            <div>
              <label className="ui-label">GitHub / Portfolio URL</label>
              <input
                type="url"
                value={profileData.personal.github}
                onChange={(e) => handlePersonalChange('github', e.target.value)}
                className="ui-input"
              />
            </div>

            <div className="md:col-span-2">
              <label className="ui-label">Professional Summary / Bio</label>
              <textarea
                rows={3}
                value={profileData.personal.summary}
                onChange={(e) => handlePersonalChange('summary', e.target.value)}
                className="ui-input"
              />
            </div>
          </div>
        )}

        {activeSubTab === 'custom' && (
          <div className="space-y-4 ui-card p-5">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Frequently asked job application questions (salary expectation, sponsorship, notice period). Add custom keys below:
            </p>

            <div className="space-y-2.5">
              {Object.entries(profileData.customFields || {}).map(([key, val]) => (
                <div
                  key={key}
                  className="flex items-center gap-3 ui-subcard p-2.5"
                >
                  <div className="w-1/3 truncate">
                    <span className="text-xs font-mono text-indigo-600 dark:text-indigo-300 font-medium">
                      {key}
                    </span>
                  </div>
                  <div className="flex-1">
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => handleCustomFieldChange(key, e.target.value)}
                      className="ui-input"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomField(key)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add new custom field */}
            <div className="p-3 bg-slate-50 dark:bg-slate-950/60 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-3">
              <input
                type="text"
                placeholder="Field name (e.g., noticePeriod)"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="ui-input !w-1/3"
              />
              <input
                type="text"
                placeholder="Field value (e.g., 2 weeks)"
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                className="ui-input flex-1"
              />
              <button type="button" onClick={handleAddCustomField} className="ui-btn-primary">
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>
        )}

        {activeSubTab === 'preview' && (
          <div className="ui-card p-5 space-y-3">
            <h3 className="ui-section-label !text-indigo-600 dark:!text-indigo-400">
              How to use in automation scripts
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Invoke the automated form filler with a single call in any userscript:
            </p>
            <pre className="p-3.5 bg-slate-950 rounded-lg font-mono text-xs text-emerald-300 overflow-x-auto border border-slate-800">
{`// Automatically fills all matching form inputs with your saved CV profile:
await autobrow.smartFillCV();

// Or fill specific elements manually:
const profile = await autobrow.getCVProfile();
await autobrow.type('input[name="first_name"]', profile.personal.firstName);
await autobrow.type('input[name="email"]', profile.personal.email);
await autobrow.click('button[type="submit"]');`}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
