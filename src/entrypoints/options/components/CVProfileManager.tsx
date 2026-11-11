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
    <div className="flex flex-col h-full bg-slate-900 text-slate-100">
      {/* Top Banner */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <User className="w-5 h-5 text-indigo-400" />
            CV & Form Autofill Profiles
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Store your personal details and custom application answers. Autobrow scripts automatically inject these into job applications, surveys, and web forms.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {savedAlert && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium bg-emerald-950/60 border border-emerald-800/40 px-3 py-1.5 rounded-lg">
              <Check className="w-3.5 h-3.5" /> Saved!
            </span>
          )}
          <button
            onClick={handleSave}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-indigo-600/20 transition-colors"
          >
            <Save className="w-4 h-4" /> Save Profile
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex gap-2 pt-4 pb-2 border-b border-slate-800 text-xs">
        <button
          onClick={() => setActiveSubTab('personal')}
          className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
            activeSubTab === 'personal'
              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          Personal Info & Links
        </button>

        <button
          onClick={() => setActiveSubTab('custom')}
          className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
            activeSubTab === 'custom'
              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
          Common Job Application Questions
        </button>

        <button
          onClick={() => setActiveSubTab('preview')}
          className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
            activeSubTab === 'preview'
              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          Script Usage Guide
        </button>
      </div>

      {/* Tab Contents */}
      <div className="flex-1 overflow-y-auto py-4 space-y-6">
        {activeSubTab === 'personal' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">First Name</label>
              <input
                type="text"
                value={profileData.personal.firstName}
                onChange={(e) => handlePersonalChange('firstName', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Last Name</label>
              <input
                type="text"
                value={profileData.personal.lastName}
                onChange={(e) => handlePersonalChange('lastName', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
              <input
                type="email"
                value={profileData.personal.email}
                onChange={(e) => handlePersonalChange('email', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Phone Number</label>
              <input
                type="tel"
                value={profileData.personal.phone}
                onChange={(e) => handlePersonalChange('phone', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">City</label>
              <input
                type="text"
                value={profileData.personal.city}
                onChange={(e) => handlePersonalChange('city', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">State / Province</label>
              <input
                type="text"
                value={profileData.personal.state}
                onChange={(e) => handlePersonalChange('state', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Country</label>
              <input
                type="text"
                value={profileData.personal.country}
                onChange={(e) => handlePersonalChange('country', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Postal / Zip Code</label>
              <input
                type="text"
                value={profileData.personal.postalCode}
                onChange={(e) => handlePersonalChange('postalCode', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1">Street Address</label>
              <input
                type="text"
                value={profileData.personal.address}
                onChange={(e) => handlePersonalChange('address', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">LinkedIn Profile URL</label>
              <input
                type="url"
                value={profileData.personal.linkedin}
                onChange={(e) => handlePersonalChange('linkedin', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">GitHub / Portfolio URL</label>
              <input
                type="url"
                value={profileData.personal.github}
                onChange={(e) => handlePersonalChange('github', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1">Professional Summary / Bio</label>
              <textarea
                rows={3}
                value={profileData.personal.summary}
                onChange={(e) => handlePersonalChange('summary', e.target.value)}
                className="w-full bg-slate-800/80 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {activeSubTab === 'custom' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-400">
              Frequently asked job application questions (e.g. salary expectation, sponsorship, notice period). You can add any custom question keys below:
            </p>

            <div className="space-y-3">
              {Object.entries(profileData.customFields || {}).map(([key, val]) => (
                <div key={key} className="flex items-center gap-3 bg-slate-850 p-2.5 rounded-lg border border-slate-800">
                  <div className="w-1/3">
                    <span className="text-xs font-mono text-indigo-300 font-semibold">{key}</span>
                  </div>
                  <div className="flex-1">
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => handleCustomFieldChange(key, e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    onClick={() => handleRemoveCustomField(key)}
                    className="p-1.5 text-slate-500 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add new custom field */}
            <div className="p-3 bg-slate-850/60 rounded-lg border border-dashed border-slate-700/60 flex items-center gap-3">
              <input
                type="text"
                placeholder="Field name (e.g., noticePeriod, desiredSalary)"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                className="w-1/3 bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                placeholder="Field value (e.g., 2 weeks, $120,000)"
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                className="flex-1 bg-slate-800 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleAddCustomField}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-xs font-medium flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </div>
        )}

        {activeSubTab === 'preview' && (
          <div className="space-y-4">
            <div className="p-4 bg-slate-950 rounded-lg border border-slate-800 space-y-2">
              <h4 className="text-xs font-bold text-indigo-300 uppercase tracking-wider">How to use in your automation scripts:</h4>
              <p className="text-xs text-slate-300">
                You can invoke the automated form filler with a single call in any userscript:
              </p>
              <pre className="p-3 bg-slate-900 rounded font-mono text-xs text-emerald-300 overflow-x-auto border border-slate-800">
{`// Automatically fills all matching form inputs with your saved CV profile:
await autobrow.smartFillCV();

// Or fill specific elements manually:
const profile = await autobrow.getCVProfile();
await autobrow.type('input[name="first_name"]', profile.personal.firstName);
await autobrow.type('input[name="email"]', profile.personal.email);
await autobrow.click('button[type="submit"]');`}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
