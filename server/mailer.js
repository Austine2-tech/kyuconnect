// Delivers the notification emails queued by the database. An email that fails is
// retried on a later call (up to five times).
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function createEmailFlusher({ supabaseAdmin, transporter, from }) {
  return async function flushEmails() {
    if (!supabaseAdmin || !from) return 0;
    let sent = 0;
    try {
      const { data: emails, error } = await supabaseAdmin.rpc('take_pending_emails', { p_limit: 10 });
      if (error) throw error;
      await Promise.all((emails || []).map(async (email) => {
        let ok = false;
        try {
          const info = await transporter.sendMail({
            from,
            to: email.email,
            subject: email.subject,
            text: `${email.body}\n\nKYU CONNECT`,
            html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;background:#0d1126;color:#f8fafc;border-radius:12px"><h2 style="color:#e879f9;margin:0 0 12px">KYU CONNECT</h2><p style="margin:0;line-height:1.5">${escapeHtml(email.body)}</p></div>`,
          });
          ok = Boolean(info.accepted?.length);
          if (ok) sent += 1;
        } catch (error) {
          console.error('Notification email failed:', error?.code || error?.message || 'error');
        }
        await supabaseAdmin.rpc('finish_email', { p_id: email.id, p_ok: ok });
      }));
    } catch (error) {
      // Email must never break a payment.
      console.error('Email queue unavailable:', error?.code || error?.message || 'error');
    }
    return sent;
  };
}
