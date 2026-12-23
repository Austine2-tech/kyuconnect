import crypto from 'node:crypto';

function isValidEmail(email = '') {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function getErrorMessage(error, fallback) {
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  if (message && message !== '{}') return message;
  if (typeof error?.code === 'string' && error.code.trim()) {
    return `${fallback} [Supabase error: ${error.code.trim()}]`;
  }
  if (Number.isInteger(error?.status)) {
    return `${fallback} [Supabase status: ${error.status}]`;
  }
  return fallback;
}

function redactEmail(value) {
  return String(value || '').replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[redacted-email]'
  );
}

function sanitizeErrorForLog(value, key = '', seen = new WeakSet()) {
  if (/password|token|secret|authorization|api[_-]?key|otp|verification[_-]?code|email|date[_-]?of[_-]?birth|full[_-]?name/i.test(key)) {
    return '[REDACTED]';
  }
  if (typeof value === 'string') {
    if (key.toLowerCase() === 'code' && /^\d{6}$/.test(value)) return '[REDACTED]';
    return redactEmail(value);
  }
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeErrorForLog(item, key, seen));
  }

  const keys = new Set([
    ...Object.getOwnPropertyNames(value),
    'cause',
    'originalError',
    'status',
    'code',
    'message',
    'details',
    'hint',
  ]);
  const sanitized = {};
  for (const property of keys) {
    if (!(property in value)) continue;
    try {
      sanitized[property] = sanitizeErrorForLog(value[property], property, seen);
    } catch {
      sanitized[property] = '[Unavailable]';
    }
  }
  return sanitized;
}

function result(statusCode, body) {
  return { statusCode, body };
}

export function createOtpService({
  supabaseAdmin,
  transporter,
  otpSecret,
  otpTtlMinutes,
  smtpUser,
  smtpPass,
  smtpFrom,
}) {
  function hashOtp(email, purpose, code) {
    return crypto
      .createHmac('sha256', otpSecret)
      .update(`${email.toLowerCase()}:${purpose}:${code}`)
      .digest('hex');
  }

  async function findAuthUserByEmail(normalizedEmail) {
    let page = 1;
    const perPage = 200;
    while (page <= 25) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      const users = data?.users || [];
      const match = users.find((user) => (user.email || '').toLowerCase() === normalizedEmail);
      if (match) return match;
      if (users.length < perPage) break;
      page += 1;
    }
    return null;
  }

  async function ensureProfileForAuthUser(authUser, normalizedEmail, fullName) {
    const profile = {
      id: authUser.id,
      kyu_email: normalizedEmail,
      full_name:
        fullName ||
        authUser.user_metadata?.full_name ||
        normalizedEmail.split('@')[0],
      is_kyu_verified:
        normalizedEmail.endsWith('@kyu.ac.ke') ||
        normalizedEmail.endsWith('@students.kyu.ac.ke'),
    };

    const { error: upsertError } = await supabaseAdmin
      .from('profiles')
      .upsert(profile, { onConflict: 'id', ignoreDuplicates: true });
    if (upsertError) throw upsertError;

    const { data: savedProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('id', authUser.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!savedProfile) throw new Error('The member profile could not be confirmed after account creation.');
  }

  async function consumeOtpRecord(otpId) {
    const { error } = await supabaseAdmin
      .from('email_otps')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', otpId);
    if (error) throw error;
  }

  function operationalErrorMessage(error, fallback, includeDiagnostics) {
    if (!includeDiagnostics) return getErrorMessage(error, fallback);
    return `${fallback} Local diagnostic: ${JSON.stringify(sanitizeErrorForLog(error))}`;
  }

  async function sendOtp(payload = {}) {
    try {
      if (!supabaseAdmin) {
        return result(500, { error: 'Server Supabase credentials are not configured.' });
      }
      if (!smtpUser || !smtpPass) {
        return result(500, { error: 'Server SMTP credentials are not configured.' });
      }
      if (!otpSecret) {
        return result(500, { error: 'Server OTP security secret is not configured.' });
      }

      const normalizedEmail = String(payload.email || '').trim().toLowerCase();
      const purpose = payload.purpose === 'recovery' ? 'recovery' : 'signup';
      if (!isValidEmail(normalizedEmail)) {
        return result(400, { error: 'Please provide a valid email address.' });
      }

      const { data: recentRows, error: recentErr } = await supabaseAdmin
        .from('email_otps')
        .select('id, created_at')
        .eq('email', normalizedEmail)
        .eq('purpose', purpose)
        .is('consumed_at', null)
        .order('created_at', { ascending: false })
        .limit(1);
      if (recentErr) return result(500, { error: recentErr.message });

      if (recentRows?.length) {
        const ageMs = Date.now() - new Date(recentRows[0].created_at).getTime();
        if (ageMs < 45_000) {
          const waitSec = Math.ceil((45_000 - ageMs) / 1000);
          return result(429, { error: `Please wait ${waitSec}s before requesting another code.` });
        }
      }

      const existingUser = await findAuthUserByEmail(normalizedEmail);
      if (purpose === 'signup' && existingUser) {
        return result(409, {
          error: 'An account with this email already exists. Switch to Member Login instead.',
        });
      }
      if (purpose === 'recovery' && !existingUser) {
        return result(404, { error: 'No KYU CONNECT account was found with that email address.' });
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const codeHash = hashOtp(normalizedEmail, purpose, code);
      const expiresAt = new Date(Date.now() + otpTtlMinutes * 60_000).toISOString();
      const { data: otpRecord, error: insertErr } = await supabaseAdmin
        .from('email_otps')
        .insert({
          email: normalizedEmail,
          purpose,
          code_hash: codeHash,
          expires_at: expiresAt,
        })
        .select('id')
        .single();
      if (insertErr) return result(500, { error: insertErr.message });
      if (!otpRecord?.id) {
        return result(500, { error: 'Could not track the verification code. Please try again.' });
      }

      console.info('OTP issued:', { requestId: otpRecord.id, purpose });
      const subject = purpose === 'recovery'
        ? 'KYU CONNECT Password Reset Code'
        : 'Your KYU CONNECT Verification Code';
      const mailInfo = await transporter.sendMail({
        from: smtpFrom || `"KYU CONNECT" <${smtpUser}>`,
        to: normalizedEmail,
        subject,
        text: `Your KYU CONNECT 6-digit code is ${code}. It expires in ${otpTtlMinutes} minutes.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 460px; margin: 0 auto; padding: 24px; background: #0d1126; color: #f8fafc; border-radius: 12px;">
            <h2 style="margin: 0 0 12px; color: #e879f9;">KYU CONNECT</h2>
            <p style="margin: 0 0 16px; color: #cbd5e1; font-size: 14px;">
              ${
                purpose === 'recovery'
                  ? 'Use the 6-digit code below to reset your password:'
                  : 'Use the 6-digit code below to verify your email address and activate your account:'
              }
            </p>
            <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px 18px; background: #070a18; border: 1px solid #6b21a8; border-radius: 8px; text-align: center; color: #ffffff;">
              ${code}
            </div>
            <p style="margin: 16px 0 0; color: #94a3b8; font-size: 12px;">
              This code expires in ${otpTtlMinutes} minutes. If you did not request this email, you can safely ignore it.
            </p>
          </div>
        `,
      });

      if (!mailInfo.accepted?.length) {
        throw new Error('The SMTP server did not accept the recipient address.');
      }

      return result(200, {
        ok: true,
        message: `The email provider accepted the message for ${normalizedEmail}. Check spam, junk, promotions, and mailbox filters; final inbox delivery is controlled by the recipient provider.`,
        requestId: otpRecord.id,
      });
    } catch (error) {
      console.error('send-otp error:', error);
      return result(500, { error: error?.message || 'Failed to send verification email via SMTP.' });
    }
  }

  async function verifyOtp(payload = {}, { includeDiagnostics = false } = {}) {
    try {
      if (!supabaseAdmin) {
        return result(500, { error: 'Server Supabase credentials are not configured.' });
      }
      if (!otpSecret) {
        return result(500, { error: 'Server OTP security secret is not configured.' });
      }

      const normalizedEmail = String(payload.email || '').trim().toLowerCase();
      const purpose = payload.purpose === 'recovery' ? 'recovery' : 'signup';
      const code = String(payload.code || '').trim();
      const password = String(payload.password || '');
      const fullName = String(payload.fullName || '').trim();
      const termsVersion = String(payload.termsVersion || '').trim().slice(0, 20);
      const otpRequestId = String(payload.otpRequestId || '').trim();

      if (!isValidEmail(normalizedEmail)) return result(400, { error: 'Invalid email address.' });
      if (!/^\d{6}$/.test(code)) return result(400, { error: 'Enter the 6-digit code.' });
      if (purpose === 'signup' && !termsVersion) {
        return result(400, { error: 'Accept the terms and conditions to create an account.' });
      }
      if (password.length < 6) {
        return result(400, { error: 'Password must be at least 6 characters.' });
      }
      if (!otpRequestId) {
        return result(400, { error: 'Request a fresh verification code before submitting it.' });
      }

      const { data: rows, error: fetchErr } = await supabaseAdmin
        .from('email_otps')
        .select('*')
        .eq('id', otpRequestId)
        .eq('email', normalizedEmail)
        .eq('purpose', purpose)
        .is('consumed_at', null)
        .limit(1);
      if (fetchErr) return result(500, { error: fetchErr.message });

      const otpRecord = rows?.[0];
      if (!otpRecord) return result(400, { error: 'No active OTP found. Request a new code.' });

      if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
        await supabaseAdmin
          .from('email_otps')
          .update({ consumed_at: new Date().toISOString() })
          .eq('id', otpRecord.id);
        return result(400, { error: 'This OTP has expired. Request a new code.' });
      }

      if (otpRecord.attempts >= otpRecord.max_attempts) {
        return result(429, { error: 'Too many failed attempts. Request a new code.' });
      }

      // Count the attempt before checking it, so parallel guesses cannot share one slot.
      const { data: claimed, error: claimError } = await supabaseAdmin
        .from('email_otps')
        .update({ attempts: otpRecord.attempts + 1 })
        .eq('id', otpRecord.id)
        .eq('attempts', otpRecord.attempts)
        .select('id');
      if (claimError) return result(500, { error: 'Could not check the code. Please try again.' });
      if (!claimed?.length) return result(429, { error: 'Please submit the code once and wait.' });

      const expectedHash = hashOtp(normalizedEmail, purpose, code);
      if (expectedHash !== otpRecord.code_hash) {
        console.warn('OTP verification mismatch:', {
          requestId: otpRecord.id,
          purpose,
          codeLength: code.length,
        });
        return result(400, { error: 'Incorrect 6-digit code. Please try again.' });
      }

      if (purpose === 'signup') {
        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email: normalizedEmail,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName || normalizedEmail.split('@')[0],
            email: normalizedEmail,
            terms_version: termsVersion,
            terms_accepted_at: new Date().toISOString(),
          },
        });

        let authUser = created?.user;
        if (createErr) {
          console.error('Supabase createUser failed:', JSON.stringify({
            error: sanitizeErrorForLog(createErr),
            signupMetadata: { hasFullName: Boolean(fullName) },
          }, null, 2));
          const existingUser = await findAuthUserByEmail(normalizedEmail);
          if (!existingUser) {
            const statusCode =
              Number.isInteger(createErr.status) && createErr.status >= 400
                ? createErr.status
                : 400;
            const fallback = 'Could not create the account. Check the information and try again.';
            return result(statusCode, {
              error: operationalErrorMessage(createErr, fallback, includeDiagnostics),
            });
          }
          authUser = existingUser;
        }

        if (!authUser?.id) {
          const error = new Error('Supabase returned no user after account creation.');
          console.error('Supabase createUser returned no user:', JSON.stringify(
            sanitizeErrorForLog(error),
            null,
            2
          ));
          const fallback = 'Supabase did not return a user after account creation.';
          return result(500, {
            error: operationalErrorMessage(error, fallback, includeDiagnostics),
          });
        }

        try {
          await ensureProfileForAuthUser(authUser, normalizedEmail, fullName);
        } catch (error) {
          console.error('Profile ensure failed:', JSON.stringify(
            sanitizeErrorForLog(error),
            null,
            2
          ));
          const fallback = 'The account exists, but its member profile could not be completed.';
          return result(500, {
            error: operationalErrorMessage(error, fallback, includeDiagnostics),
          });
        }

        try {
          await consumeOtpRecord(otpRecord.id);
        } catch (error) {
          console.error('OTP consumption failed after signup:', JSON.stringify(
            sanitizeErrorForLog(error),
            null,
            2
          ));
          const fallback = 'The account was created, but the verification code could not be marked as used.';
          return result(500, {
            error: operationalErrorMessage(error, fallback, includeDiagnostics),
          });
        }

        return result(200, {
          ok: true,
          userId: authUser.id,
          message: 'Email verified and account created!',
        });
      }

      const existingUser = await findAuthUserByEmail(normalizedEmail);
      if (!existingUser) return result(404, { error: 'Account not found.' });
      await consumeOtpRecord(otpRecord.id);

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
        password,
      });
      if (updateErr) return result(400, { error: updateErr.message });
      return result(200, { ok: true, message: 'Password reset successful!' });
    } catch (error) {
      console.error('verify-otp error:', error);
      return result(500, { error: error?.message || 'Failed to verify OTP.' });
    }
  }

  return { sendOtp, verifyOtp };
}
