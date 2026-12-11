// The account: host or staff (team, 20261219000000_team_crm.sql), and the host's own quick replies.
// Staff see the host's stays, guests and requests; they do not edit guides, see statistics, delete stays or manage the team.
import type { Session } from '@supabase/supabase-js';
import { QUICK_REPLIES } from '../../shared/requests';
import { saveQuickReplies, teamAccept, teamInfo, teamInvite, teamLeave, teamRemove, type TeamInfo } from './cloud';
import { $, busy, esc } from './ui';
import { t } from './i18n';
import { H } from './hicons';
import { alertBox, confirmBox, promptBox } from './dialog';

let info: TeamInfo | null = null;
let replies: string[] | null = null;

export const isStaff = () => info?.role === 'staff';

/** After sign-in: join a team if invited, then learn the role (the page hides what staff may not do). */
export async function loadAccount(session: Session | null): Promise<void> {
  const r = await teamAccept();
  if (r === 'has_stays') void alertBox(t('You were invited to a team, but this account already has its own stays. Ask the host to invite another e-mail address.'));
  info = await teamInfo();
  document.body.classList.toggle('is-staff', isStaff());
  const q = session?.user.user_metadata?.quickReplies;
  replies = Array.isArray(q) ? q.filter((x): x is string => typeof x === 'string' && !!x.trim()) : null;
  const who = $('home-team-note');
  if (who) {
    who.hidden = !isStaff();
    if (info?.role === 'staff') who.textContent = t('Team of {email}', { email: info.owner_email });
  }
}

/** The host's quick replies (their own, else the built-in ones in the host's language). */
export const quickReplies = (): string[] => replies ?? QUICK_REPLIES.map((x) => t(x));

/** "Edit quick replies": one per line. */
export async function editQuickReplies(): Promise<boolean> {
  const v = await promptBox(t('Your quick replies, one per line (at most 12):'), { multiline: true, value: quickReplies().join('\n'), ok: t('Save') });
  if (v === null) return false;
  const list = v.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  try {
    await saveQuickReplies(list);
    replies = list.length ? list : null;
    return true;
  } catch (e) {
    void alertBox((e as Error).message);
    return false;
  }
}

// ---------- the team dialog (host) ----------
export async function openTeam() {
  $('team').hidden = false;
  const card = $('team-card');
  card.innerHTML = `<p class="muted">${t('Loading…')}</p>`;
  info = await teamInfo();
  if (!info) {
    card.innerHTML = `<button type="button" class="modal-x" data-team-close title="${esc(t('Close'))}">${H.close}</button>
      <h2>${t('Team')}</h2><p class="msg err">${esc(t('The database is not updated yet: run supabase/migrations/20261219000000_team_crm.sql (see README).'))}</p>`;
    card.querySelector<HTMLElement>('[data-team-close]')!.onclick = () => ($('team').hidden = true);
    return;
  }
  if (info.role === 'staff') {
    card.innerHTML = `<button type="button" class="modal-x" data-team-close title="${esc(t('Close'))}">${H.close}</button>
      <h2>${t('Team')}</h2>
      <p>${esc(t('You work in the team of {email}.', { email: info.owner_email }))}</p>
      <button class="danger" data-leave>${t('Leave this team')}</button>`;
    card.querySelector<HTMLElement>('[data-team-close]')!.onclick = () => ($('team').hidden = true);
    card.querySelector<HTMLElement>('[data-leave]')!.onclick = async () => {
      if (!(await confirmBox(t('Leave this team? You will no longer see its stays and requests.'), { danger: true, ok: t('Leave') }))) return;
      await teamLeave().catch((e) => void alertBox((e as Error).message));
      location.reload();
    };
    return;
  }
  const people = [
    ...info.members.map((m) => ({ email: m.email, state: t('Member') })),
    ...info.invites.map((e) => ({ email: e, state: t('Invited, not signed in yet') })),
  ];
  card.innerHTML = `<button type="button" class="modal-x" data-team-close title="${esc(t('Close'))}">${H.close}</button>
    <h2>${t('Team')}</h2>
    <p class="muted small">${t('People who help you (receptionist, cleaner, co-host). They see your stays, guests and requests, mark rooms ready and answer guests, and can connect their own Telegram. They cannot edit guides, see statistics, delete stays or manage the team.')}</p>
    <form class="row tm-add" id="team-form">
      <input id="team-email" type="email" required placeholder="${esc(t('E-mail of the person'))}">
      <button class="primary" type="submit">${H.plus}<span>${t('Invite')}</span></button>
    </form>
    <p class="muted small">${t('They create an account with this e-mail on this site (or sign in) and join your team automatically.')}</p>
    <div class="tm-list">${
      people.length
        ? people
            .map(
              (p) => `<div class="tm-row"><span class="av">${esc(p.email.slice(0, 1).toUpperCase())}</span><span class="tx"><b>${esc(p.email)}</b><small>${esc(p.state)}</small></span>
                <button class="small danger icon-btn" data-rm="${esc(p.email)}" title="${esc(t('Remove'))}">${H.trash}</button></div>`,
            )
            .join('')
        : `<div class="empty-state">${t('No one yet.')}</div>`
    }</div>`;
  card.querySelector<HTMLElement>('[data-team-close]')!.onclick = () => ($('team').hidden = true);
  $<HTMLFormElement>('team-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      busy(t('Saving…'));
      await teamInvite($<HTMLInputElement>('team-email').value);
      await openTeam();
    } catch (err) {
      void alertBox((err as Error).message);
    } finally {
      busy(null);
    }
  };
  card.querySelectorAll<HTMLElement>('[data-rm]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmBox(t('Remove {email} from your team? They lose access right away.', { email: b.dataset.rm! }), { danger: true, ok: t('Remove') }))) return;
      await teamRemove(b.dataset.rm!).catch((err) => void alertBox((err as Error).message));
      await openTeam();
    };
  });
}
