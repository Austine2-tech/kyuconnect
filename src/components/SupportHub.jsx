import Linkify from './Linkify';
import { useCallback, useEffect, useState } from 'react';
import {
  LifeBuoy,
  MessageCircle,
  Send,
  ShieldCheck,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  ExternalLink,
  Save,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

function sanitizeWhatsAppNumber(raw) {
  return String(raw || '').replace(/[^\d]/g, '');
}

export default function SupportHub({ isAdmin: isAdminProp = false }) {
  const { user, profile } = useAuth();
  const isAdmin =
    isAdminProp ||
    profile?.role === 'admin' ||
    profile?.is_admin === true ||
    user?.app_metadata?.role === 'admin';

  const [subTab, setSubTab] = useState('internal'); // 'internal' | 'whatsapp'
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Internal support tickets state
  const [tickets, setTickets] = useState([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [category, setCategory] = useState('Marketplace & Escrow');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState({});

  // WhatsApp support contacts state
  const [waContacts, setWaContacts] = useState([]);
  const [loadingWa, setLoadingWa] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [waForm, setWaForm] = useState({
    admin_name: '',
    department: 'General Support',
    phone_number: '',
    default_message: 'Hello KYU CONNECT Support, I need assistance with...',
    is_active: true,
    sort_order: 0,
  });
  const [savingWa, setSavingWa] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const { data, error } = await supabase
        .from('support_tickets')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setTickets(data || []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load support tickets.');
    } finally {
      setLoadingTickets(false);
    }
  }, []);

  const loadWaContacts = useCallback(async () => {
    setLoadingWa(true);
    try {
      const { data, error } = await supabase
        .from('whatsapp_support_contacts')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      setWaContacts(data || []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load WhatsApp support contacts.');
    } finally {
      setLoadingWa(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadTickets);
    Promise.resolve().then(loadWaContacts);
  }, [loadTickets, loadWaContacts]);

  async function handleCreateTicket(e) {
    e.preventDefault();
    if (!user) {
      setErrorMsg('Please sign in to submit a support request.');
      return;
    }
    if (!subject.trim() || !message.trim()) return;

    setSubmittingTicket(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.from('support_tickets').insert({
        user_id: user.id,
        category,
        subject: subject.trim(),
        message: message.trim(),
        status: 'open',
      });
      if (error) throw error;

      setSubject('');
      setMessage('');
      setSuccessMsg('Support ticket submitted. An admin will respond shortly.');
      await loadTickets();
    } catch (err) {
      setErrorMsg(err.message || 'Could not submit ticket.');
    } finally {
      setSubmittingTicket(false);
    }
  }

  async function handleAdminTicketUpdate(ticket, status) {
    setErrorMsg('');
    setSuccessMsg('');
    const replyText =
      replyDrafts[ticket.id] !== undefined
        ? replyDrafts[ticket.id]
        : ticket.admin_reply || '';

    try {
      const { error } = await supabase
        .from('support_tickets')
        .update({
          status,
          admin_reply: replyText,
          replied_by: user?.id || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', ticket.id);
      if (error) throw error;
      setSuccessMsg('Ticket updated.');
      await loadTickets();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to update ticket.');
    }
  }

  function startEditWa(contact) {
    setEditingId(contact.id);
    setWaForm({
      admin_name: contact.admin_name || '',
      department: contact.department || 'General Support',
      phone_number: contact.phone_number || '',
      default_message: contact.default_message || '',
      is_active: contact.is_active ?? true,
      sort_order: contact.sort_order ?? 0,
    });
  }

  function resetWaForm() {
    setEditingId(null);
    setWaForm({
      admin_name: '',
      department: 'General Support',
      phone_number: '',
      default_message: 'Hello KYU CONNECT Support, I need assistance with...',
      is_active: true,
      sort_order: waContacts.length,
    });
  }

  async function handleSaveWaContact(e) {
    e.preventDefault();
    if (!isAdmin) return;
    if (!waForm.admin_name.trim() || !waForm.phone_number.trim()) {
      setErrorMsg('Provide admin name and WhatsApp phone number.');
      return;
    }

    setSavingWa(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const payload = {
        admin_name: waForm.admin_name.trim(),
        department: waForm.department.trim() || 'General Support',
        phone_number: waForm.phone_number.trim(),
        default_message: waForm.default_message.trim(),
        is_active: Boolean(waForm.is_active),
        sort_order: Number(waForm.sort_order || 0),
        updated_by: user?.id || null,
        updated_at: new Date().toISOString(),
      };

      if (editingId) {
        const { error } = await supabase
          .from('whatsapp_support_contacts')
          .update(payload)
          .eq('id', editingId);
        if (error) throw error;
        setSuccessMsg('WhatsApp support contact updated.');
      } else {
        const { error } = await supabase
          .from('whatsapp_support_contacts')
          .insert(payload);
        if (error) throw error;
        setSuccessMsg('WhatsApp support admin added.');
      }

      resetWaForm();
      await loadWaContacts();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save WhatsApp support contact.');
    } finally {
      setSavingWa(false);
    }
  }

  async function handleDeleteWaContact(id) {
    if (!isAdmin) return;
    setErrorMsg('');
    try {
      const { error } = await supabase
        .from('whatsapp_support_contacts')
        .delete()
        .eq('id', id);
      if (error) throw error;
      if (editingId === id) resetWaForm();
      await loadWaContacts();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to delete WhatsApp contact.');
    }
  }

  const visibleWaContacts = isAdmin
    ? waContacts
    : waContacts.filter((c) => c.is_active);

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0c1024] p-4">
        <div>
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-fuchsia-400" />
            <h2 className="text-lg font-bold tracking-tight">KYU Support Center</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Submit an internal support ticket or reach an admin directly on WhatsApp.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setSubTab('internal');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'internal'
                ? 'bg-fuchsia-600 text-white'
                : 'border border-slate-700 bg-[#070a18] text-slate-300 hover:border-slate-600'
            }`}
          >
            <LifeBuoy className="h-3.5 w-3.5" />
            Internal Support
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('whatsapp');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'whatsapp'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-700 bg-[#070a18] text-slate-300 hover:border-slate-600'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            WhatsApp Support
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
          {successMsg}
        </div>
      )}

      {subTab === 'internal' ? (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateTicket}
            className="space-y-3 rounded-2xl border border-slate-800 bg-[#0c1024] p-4"
          >
            <h3 className="text-sm font-bold text-white">New Internal Support Ticket</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
                >
                  <option value="Marketplace & Escrow">Marketplace & Escrow</option>
                  <option value="Account & Login">Account & Login</option>
                  <option value="Campus Events">Campus Events</option>
                  <option value="Report an Issue">Report an Issue</option>
                  <option value="General">General</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of your request"
                  className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Message</label>
              <textarea
                rows={3}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your issue or item exchange question..."
                className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingTicket}
                className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" />
                {submittingTicket ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-200">
              {isAdmin ? 'All Student Support Tickets (Admin Queue)' : 'My Support Tickets'}
            </h3>

            {loadingTickets ? (
              <div className="text-xs text-slate-400 py-4">Loading tickets...</div>
            ) : tickets.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0c1024] p-5 text-xs text-slate-400">
                No support tickets yet.
              </div>
            ) : (
              tickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-slate-800 bg-[#0c1024] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-medium text-fuchsia-300">
                        {t.category}
                      </span>
                      <h4 className="font-bold text-sm text-white">{t.subject}</h4>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                        t.status === 'resolved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : t.status === 'in_progress'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {t.status.replace('_', ' ')}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 whitespace-pre-line"><Linkify text={t.message} /></p>

                  {t.admin_reply && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200">
                      <span className="font-semibold block mb-1">Admin Response:</span>
                      {t.admin_reply}
                    </div>
                  )}

                  {isAdmin && (
                    <div className="pt-2 border-t border-slate-800 space-y-2">
                      <textarea
                        rows={2}
                        value={
                          replyDrafts[t.id] !== undefined
                            ? replyDrafts[t.id]
                            : t.admin_reply || ''
                        }
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [t.id]: e.target.value,
                          }))
                        }
                        placeholder="Write admin reply..."
                        className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-1.5 text-xs text-white focus:border-fuchsia-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleAdminTicketUpdate(t, 'in_progress')}
                          className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          Save Reply (In Progress)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminTicketUpdate(t, 'resolved')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Resolve & Send Reply
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {isAdmin && (
            <form
              onSubmit={handleSaveWaContact}
              className="space-y-3 rounded-2xl border border-indigo-500/30 bg-[#0c1024] p-4"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-200">
                  <ShieldCheck className="h-4 w-4" />
                  {editingId
                    ? 'Edit WhatsApp Support Admin'
                    : 'Admin Dashboard: Add / Manage WhatsApp Support'}
                </span>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetWaForm}
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" /> Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Admin Name</label>
                  <input
                    type="text"
                    required
                    value={waForm.admin_name}
                    onChange={(e) =>
                      setWaForm((f) => ({ ...f, admin_name: e.target.value }))
                    }
                    placeholder="e.g. Admin Austine"
                    className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Role / Desk Label
                  </label>
                  <input
                    type="text"
                    required
                    value={waForm.department}
                    onChange={(e) =>
                      setWaForm((f) => ({ ...f, department: e.target.value }))
                    }
                    placeholder="e.g. Escrow & Exchange Desk"
                    className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    WhatsApp Number (with country code)
                  </label>
                  <input
                    type="text"
                    required
                    value={waForm.phone_number}
                    onChange={(e) =>
                      setWaForm((f) => ({ ...f, phone_number: e.target.value }))
                    }
                    placeholder="e.g. 254712345678"
                    className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-300 mb-1">
                    Pre-filled WhatsApp Message
                  </label>
                  <input
                    type="text"
                    value={waForm.default_message}
                    onChange={(e) =>
                      setWaForm((f) => ({ ...f, default_message: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#070a18] px-3 py-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={waForm.is_active}
                      onChange={(e) =>
                        setWaForm((f) => ({ ...f, is_active: e.target.checked }))
                      }
                    />
                    Active on Page
                  </label>

                  <button
                    type="submit"
                    disabled={savingWa}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    {savingWa ? 'Saving...' : editingId ? 'Update' : 'Add Admin'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {loadingWa ? (
            <div className="text-xs text-slate-400 py-4">
              Loading WhatsApp support contacts...
            </div>
          ) : visibleWaContacts.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-[#0c1024] p-6 text-center text-xs text-slate-400">
              No WhatsApp support contacts configured yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleWaContacts.map((contact) => {
                const digits = sanitizeWhatsAppNumber(contact.phone_number);
                const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(
                  contact.default_message || ''
                )}`;

                return (
                  <div
                    key={contact.id}
                    className="rounded-2xl border border-slate-800 bg-[#0c1024] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-400">
                          {contact.department}
                        </span>
                        {isAdmin && (
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] uppercase ${
                              contact.is_active
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {contact.is_active ? 'Active' : 'Hidden'}
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-base text-white">
                        {contact.admin_name}
                      </h4>
                      <p className="text-xs text-slate-400">+{digits}</p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition"
                      >
                        <MessageCircle className="h-4 w-4" />
                        Chat on WhatsApp
                        <ExternalLink className="h-3 w-3" />
                      </a>

                      {isAdmin && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditWa(contact)}
                            title="Edit WhatsApp contact"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWaContact(contact.id)}
                            title="Delete WhatsApp contact"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950/60 hover:text-rose-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
