import { useState } from 'react';
import { AdminDashboard } from './AdminDashboard';
import CampusEventsHub from './CampusEventsHub';
import CampusMarketplaceHub from './CampusMarketplaceHub';
import CampusFeed from './CampusFeed';
import ConfessionHub from './ConfessionHub';
import DirectMessagesHub from './DirectMessagesHub';
import HiringHub from './HiringHub';
import LostAndFoundHub from './LostAndFoundHub';
import NotificationCenter from './NotificationCenter';
import SupportHub from './SupportHub';
import UmalayaHub from './UmalayaHub';
import FeeSettings from './FeeSettings';
import SafetyReportModal from './SafetyReportModal';

const SECTIONS = [
  ['work', 'Pending work'],
  ['members', 'Members'],
  ['fees', 'Fees'],
  ['content', 'Moderate content'],
  ['announce', 'Announcements'],
  ['support', 'Support'],
  ['messages', 'Messages'],
  ['log', 'Activity log'],
];

const CONTENT = [
  ['feed', 'Feed'],
  ['market', 'Market'],
  ['events', 'Events'],
  ['hiring', 'Hiring'],
  ['umalaya', 'Umalaya'],
  ['confessions', 'Confessions'],
  ['lost', 'Lost & Found'],
];

function Tabs({ label, items, value, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1.5 overflow-x-auto pb-1">
      {items.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold ${value === id ? 'bg-rose-600 text-white' : 'border border-slate-700 text-slate-300'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// The only screen an administrator sees. Members never get this component.
export default function AdminConsole({ currentUser, profile }) {
  const [section, setSection] = useState('work');
  const [content, setContent] = useState('feed');
  const [partner, setPartner] = useState({ code: '', draft: '' });
  const [reporting, setReporting] = useState(null);

  function openMessage(code, draft = '') {
    setPartner({ code, draft });
    setSection('messages');
  }

  const hubs = {
    feed: <CampusFeed onMessageMember={openMessage} onReportUser={setReporting} onOpenProfile={openMessage} />,
    market: <CampusMarketplaceHub onMessageMember={openMessage} />,
    events: <CampusEventsHub onMessageMember={openMessage} onOpenProfile={openMessage} />,
    hiring: <HiringHub onMessageMember={openMessage} />,
    umalaya: <UmalayaHub onReportUser={setReporting} />,
    confessions: <ConfessionHub />,
    lost: <LostAndFoundHub />,
  };

  return (
    <div className="space-y-4 rounded-2xl border border-rose-500/30 bg-[#05060c] p-3 sm:p-4">
      <div>
        <h2 className="text-base font-bold text-white">Admin control room</h2>
        <p className="break-all text-[11px] text-slate-400">Signed in as {currentUser?.email}</p>
      </div>
      <Tabs label="Admin sections" items={SECTIONS} value={section} onChange={setSection} />

      {['work', 'members', 'log'].includes(section) && (
        <AdminDashboard key={section} section={section} currentUser={currentUser} profile={profile} />
      )}
      {section === 'fees' && <FeeSettings />}
      {section === 'content' && (
        <>
          <Tabs label="Content areas" items={CONTENT} value={content} onChange={setContent} />
          {hubs[content]}
        </>
      )}
      {section === 'announce' && <NotificationCenter />}
      {section === 'support' && <SupportHub />}
      {section === 'messages' && (
        <DirectMessagesHub key={`${partner.code}:${partner.draft}`} initialPartnerCode={partner.code} initialDraft={partner.draft} />
      )}
      {reporting && <SafetyReportModal targetMember={reporting} onClose={() => setReporting(null)} />}
    </div>
  );
}
