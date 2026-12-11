// Editor, left column: what a printed guide book has besides the house itself (plan §21):
//   👤 host profile (the same in all stays), 🎁 gifts, 💡 good to know, ⭐ reviews, 🪪 passport / ID photos.
import type { Property, Tip } from '../../shared/types';
import { newId, thumbUrl } from '../../shared/tree';
import { REVIEW_SITES, TIP_TEMPLATES } from '../../shared/guide';
import { listProperties, uploadPhoto } from './cloud';
import { hostProfileEdited, tipEdited } from './nearbyEditor';
import { busy, esc } from './ui';
import { t } from './i18n';
import { alertBox } from './dialog';
import { H, sectionHead } from './hicons';

export interface GuideCtx {
  property: () => Property;
  rowId: () => string | null;
  save: () => void;
  changed: () => void;
}

const open = { host: false, perks: false, tips: false, reviews: false, ids: false };
let tipPick: 'templates' | 'others' | null = null;

// "Good to know" blocks of the host's other stays (picked again with the same id: later changes are copied)
let otherTips: { tip: Tip; stays: string[] }[] | null = null;
let otherFor = '';
function loadOtherTips(ctx: GuideCtx, rerender: () => void) {
  const id = ctx.rowId();
  if (!id || otherFor === id) return;
  otherFor = id;
  void listProperties()
    .then((rows) => {
      const m = new Map<string, { tip: Tip; stays: string[] }>();
      for (const r of rows)
        if (r.id !== id)
          for (const x of (r.data.tips ?? []) as Tip[]) {
            if (!x?.id || !(x.title || x.text)) continue;
            const e = m.get(x.id) ?? { tip: x, stays: [] };
            e.stays.push(r.data.name || r.code);
            m.set(x.id, e);
          }
      otherTips = [...m.values()];
    })
    .catch(() => (otherTips = []))
    .finally(rerender);
}

const details = (key: keyof typeof open, icon: string, title: string, badge: string | number | boolean, body: string) =>
  `<details class="settings" data-gx="${key}"${open[key] ? ' open' : ''}><summary>${sectionHead(icon, title, badge)}</summary>${body}</details>`;

/** The five sections, each placed in its own group of the left column. */
export function guideSections(p: Property): Record<keyof typeof open, string> {
  const h = p.host;
  const hostBody = `
    <p class="muted">${t('Shown with your welcome message. The same in all your stays: a change here is copied to the others.')}</p>
    <div class="row nb-photo">
      ${h.photo ? `<img src="${esc(thumbUrl(h.photo))}" alt="">` : ''}
      <label class="button small">${t(h.photo ? 'Replace photo' : 'Choose photo')}<input data-hostphoto type="file" accept="image/*" hidden></label>
      ${h.photo ? `<button class="small danger" data-hostphoto-del>${t('Remove')}</button>` : ''}
    </div>
    <label>${t('Your name')}</label><input data-host="name" value="${esc(h.name)}">
    <label>${t('Brand (optional)')}</label><input data-host="brand" value="${esc(h.brand)}" placeholder="${esc(t('e.g. Sunset Homes'))}">
    <label>${t('E-mail (optional)')}</label><input data-host="email" type="email" value="${esc(h.email)}">
    <label>${t('Website (optional)')}</label><input data-host="website" value="${esc(h.website)}" placeholder="https://…">
    <label>Facebook</label><input data-host="facebook" value="${esc(h.facebook)}" placeholder="https://facebook.com/…">
    <label>Instagram</label><input data-host="instagram" value="${esc(h.instagram)}" placeholder="https://instagram.com/…">
    <label class="gx-inline" style="margin-top:12px"><input type="checkbox" data-away-on ${h.away ? 'checked' : ''}> ${t('Quiet hours')}</label>
    <p class="muted small">${t('Guests who write in these hours see when you will answer (and your phone for something urgent).')}</p>
    <div class="row gx-away" ${h.away ? '' : 'hidden'}>
      <input type="time" data-away="from" value="${esc(h.away?.from ?? '22:00')}"> → <input type="time" data-away="to" value="${esc(h.away?.to ?? '07:00')}">
    </div>`;

  const perkBody = `
    <p class="muted">${t('Gifts guests see on their Home, e.g. welcome fruit, or a free SIM card for stays of 3 nights or more.')}</p>
    ${p.perks
      .map(
        (x, i) => `<div class="box gx-item" data-perk="${i}">
          <input data-pf="text" value="${esc(x.text)}" placeholder="${esc(t('e.g. Free 4G SIM card'))}" maxlength="160">
          <div class="row" style="margin-top:6px"><label class="gx-inline">${t('From')} <input data-pf="minNights" type="number" min="0" max="365" value="${x.minNights}" style="width:64px"> ${t('nights (0 = everyone)')}</label></div>
          <input data-pf="url" value="${esc(x.url)}" placeholder="${esc(t('Link (optional)'))}" style="margin-top:6px">
          <button class="small danger" data-perk-del style="margin-top:6px">${t('Delete')}</button>
        </div>`,
      )
      .join('')}
    <button class="small" data-perk-add>${t('+ Add a gift')}</button>`;

  const others = (otherTips ?? []).filter((o) => !p.tips.some((x) => x.id === o.tip.id));
  const templates = TIP_TEMPLATES[p.lang].filter((x) => !p.tips.some((y) => y.title === x.title));
  const tipBody = `
    <p class="muted">${t('Short info for guests from abroad (power sockets, money, Grab…), shown in the FAQ tab.')}</p>
    ${p.tips
      .map(
        (x, i) => `<div class="box gx-item" data-tip="${i}">
          <input data-tf="title" value="${esc(x.title)}" placeholder="${esc(t('Title'))}" maxlength="80">
          <textarea data-tf="text" placeholder="${esc(t('Text'))}" style="margin-top:6px">${esc(x.text)}</textarea>
          <div class="row" style="margin-top:6px"><button class="small danger" data-tip-del>${t('Delete')}</button></div>
        </div>`,
      )
      .join('')}
    <div class="row wrap">
      <button class="small" data-tip-add>${t('+ New')}</button>
      <button class="small" data-tip-pick="templates" ${templates.length ? '' : 'disabled'}>${t('+ Suggestions')}</button>
      <button class="small" data-tip-pick="others" ${otherTips && !others.length ? 'disabled' : ''}>${t('+ From my other stays')}${others.length ? ` (${others.length})` : ''}</button>
    </div>
    ${
      tipPick === 'templates'
        ? `<div class="box nb-pick">${templates.map((x, i) => `<label class="check"><input type="checkbox" data-tpl="${i}"> ${esc(x.title)}</label>`).join('')}
            <div class="row" style="margin-top:6px"><button class="primary small" data-tip-addsel>${t('Add selected')}</button><button class="small" data-tip-cancel>${t('Cancel')}</button></div></div>`
        : tipPick === 'others'
          ? `<div class="box nb-pick">${
              otherTips
                ? others.map((o) => `<label class="check"><input type="checkbox" data-oth="${esc(o.tip.id)}"> ${esc(o.tip.title || o.tip.text.slice(0, 40))} <small class="muted">· ${esc(o.stays.join(', '))}</small></label>`).join('')
                : `<p class="muted">${t('Loading…')}</p>`
            }
            <div class="row" style="margin-top:6px"><button class="primary small" data-tip-addsel>${t('Add selected')}</button><button class="small" data-tip-cancel>${t('Cancel')}</button></div></div>`
          : ''
    }`;

  const reviewBody = `
    <p class="muted">${t('After check-out guests rate their stay. 5 stars: they see these links. Fewer stars: their feedback goes only to you.')}</p>
    ${p.reviewLinks
      .map(
        (x, i) => `<div class="row co-row" data-rv="${i}">
          <input data-rf="name" value="${esc(x.name)}" placeholder="Airbnb" style="max-width:120px">
          <input data-rf="url" value="${esc(x.url)}" placeholder="https://…">
          <button class="small danger icon-btn" data-rv-del title="${esc(t('Delete'))}">${H.close}</button>
        </div>`,
      )
      .join('')}
    <div class="row wrap" style="margin-top:6px">${REVIEW_SITES.filter((n) => !p.reviewLinks.some((x) => x.name === n))
      .map((n) => `<button class="small" data-rv-add="${esc(n)}">+ ${esc(n)}</button>`)
      .join('')}</div>`;

  const idBody = `
    <label class="check"><input type="checkbox" data-id-on ${p.idDocs.enabled ? 'checked' : ''}> ${t('Ask guests with a personal link for a photo of their passport / ID')}</label>
    <label>${t('Note for guests (optional)')}</label>
    <textarea data-id-note placeholder="${esc(t('e.g. Needed for the residence registration with the local police.'))}">${esc(p.idDocs.note)}</textarea>
    <p class="muted small">${t('Only you can open the photos (Guests). They are deleted automatically 7 days after check-out.')}</p>`;

  return {
    host: details('host', H.user, t('Host profile'), !!h.name, hostBody),
    perks: details('perks', H.gift, t('Gifts for guests'), p.perks.length, perkBody),
    tips: details('tips', H.tip, t('Good to know'), p.tips.length, tipBody),
    reviews: details('reviews', H.star, t('Reviews'), p.reviewLinks.length, reviewBody),
    ids: details('ids', H.idCard, t('Passport / ID photos'), p.idDocs.enabled, idBody),
  };
}

export function bindGuide(el: HTMLElement, ctx: GuideCtx, rerender: () => void) {
  const p = ctx.property();
  el.querySelectorAll<HTMLDetailsElement>('[data-gx]').forEach((d) => {
    d.ontoggle = () => {
      open[d.dataset.gx as keyof typeof open] = d.open;
      if (d.open && d.dataset.gx === 'tips') loadOtherTips(ctx, rerender);
    };
  });
  if (open.tips) loadOtherTips(ctx, rerender);

  // host profile
  el.querySelectorAll<HTMLInputElement>('[data-host]').forEach((input) => {
    input.oninput = () => {
      p.host[input.dataset.host as 'name' | 'brand' | 'email' | 'website' | 'facebook' | 'instagram'] = input.value.trim() ? input.value : '';
      hostProfileEdited();
      ctx.save();
    };
  });
  const awayOn = el.querySelector<HTMLInputElement>('[data-away-on]');
  const awayTimes = () => ({
    from: el.querySelector<HTMLInputElement>('[data-away="from"]')?.value || '22:00',
    to: el.querySelector<HTMLInputElement>('[data-away="to"]')?.value || '07:00',
  });
  if (awayOn)
    awayOn.onchange = () => {
      p.host.away = awayOn.checked ? awayTimes() : null;
      el.querySelector<HTMLElement>('.gx-away')!.hidden = !awayOn.checked;
      hostProfileEdited();
      ctx.save();
    };
  el.querySelectorAll<HTMLInputElement>('[data-away]').forEach((input) => {
    input.onchange = () => {
      if (!awayOn?.checked) return;
      p.host.away = awayTimes();
      hostProfileEdited();
      ctx.save();
    };
  });
  const photo = el.querySelector<HTMLInputElement>('[data-hostphoto]');
  if (photo)
    photo.onchange = async () => {
      const file = photo.files?.[0];
      photo.value = '';
      if (!file) return;
      try {
        busy(t('Uploading photo…'));
        p.host.photo = await uploadPhoto(file, 'host');
        hostProfileEdited();
        ctx.changed();
      } catch (err) {
        void alertBox(t('Upload failed: {error}', { error: (err as Error).message }));
      } finally {
        busy(null);
      }
    };
  const photoDel = el.querySelector<HTMLElement>('[data-hostphoto-del]');
  if (photoDel)
    photoDel.onclick = () => {
      p.host.photo = null;
      hostProfileEdited();
      ctx.changed();
    };

  // gifts
  el.querySelectorAll<HTMLElement>('[data-perk]').forEach((box) => {
    const x = p.perks[Number(box.dataset.perk)];
    box.querySelectorAll<HTMLInputElement>('[data-pf]').forEach((input) => {
      input.oninput = () => {
        const f = input.dataset.pf!;
        if (f === 'minNights') x.minNights = Math.max(0, Math.min(365, Math.floor(Number(input.value) || 0)));
        else x[f as 'text' | 'url'] = input.value;
        ctx.save();
      };
    });
    box.querySelector<HTMLElement>('[data-perk-del]')!.onclick = () => {
      p.perks = p.perks.filter((y) => y !== x);
      ctx.changed();
    };
  });
  el.querySelector<HTMLElement>('[data-perk-add]')!.onclick = () => {
    p.perks.push({ id: newId('g'), text: '', minNights: 0, url: '' });
    open.perks = true;
    ctx.changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-perk] [data-pf="text"]');
    inputs[inputs.length - 1]?.focus();
  };

  // good to know
  el.querySelectorAll<HTMLElement>('[data-tip]').forEach((box) => {
    const x = p.tips[Number(box.dataset.tip)];
    box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-tf]').forEach((input) => {
      input.oninput = () => {
        x[input.dataset.tf as 'title' | 'text'] = input.value;
        tipEdited(x.id);
        ctx.save();
      };
    });
    box.querySelector<HTMLElement>('[data-tip-del]')!.onclick = () => {
      p.tips = p.tips.filter((y) => y !== x);
      ctx.changed();
    };
  });
  el.querySelector<HTMLElement>('[data-tip-add]')!.onclick = () => {
    p.tips.push({ id: newId('t'), title: '', text: '' });
    open.tips = true;
    ctx.changed();
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-tip] [data-tf="title"]');
    inputs[inputs.length - 1]?.focus();
  };
  el.querySelectorAll<HTMLElement>('[data-tip-pick]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.tipPick as 'templates' | 'others';
      tipPick = tipPick === k ? null : k;
      if (k === 'others') loadOtherTips(ctx, rerender);
      rerender();
    };
  });
  el.querySelector<HTMLElement>('[data-tip-cancel]')?.addEventListener('click', () => {
    tipPick = null;
    rerender();
  });
  el.querySelector<HTMLElement>('[data-tip-addsel]')?.addEventListener('click', () => {
    if (tipPick === 'templates') {
      const tpl = TIP_TEMPLATES[p.lang].filter((x) => !p.tips.some((y) => y.title === x.title));
      el.querySelectorAll<HTMLInputElement>('[data-tpl]:checked').forEach((c) => {
        const x = tpl[Number(c.dataset.tpl)];
        if (x) p.tips.push({ id: newId('t'), ...x });
      });
    } else {
      el.querySelectorAll<HTMLInputElement>('[data-oth]:checked').forEach((c) => {
        const o = otherTips?.find((x) => x.tip.id === c.dataset.oth);
        if (o && !p.tips.some((x) => x.id === o.tip.id)) p.tips.push(structuredClone(o.tip));
      });
    }
    tipPick = null;
    ctx.changed();
  });

  // reviews
  el.querySelectorAll<HTMLElement>('[data-rv]').forEach((row) => {
    const x = p.reviewLinks[Number(row.dataset.rv)];
    row.querySelectorAll<HTMLInputElement>('[data-rf]').forEach((input) => {
      input.oninput = () => {
        x[input.dataset.rf as 'name' | 'url'] = input.value;
        ctx.save();
      };
    });
    row.querySelector<HTMLElement>('[data-rv-del]')!.onclick = () => {
      p.reviewLinks = p.reviewLinks.filter((y) => y !== x);
      ctx.changed();
    };
  });
  el.querySelectorAll<HTMLElement>('[data-rv-add]').forEach((b) => {
    b.onclick = () => {
      p.reviewLinks.push({ id: newId('r'), name: b.dataset.rvAdd!, url: '' });
      open.reviews = true;
      ctx.changed();
      const inputs = document.querySelectorAll<HTMLInputElement>('[data-rv] [data-rf="url"]');
      inputs[inputs.length - 1]?.focus();
    };
  });

  // passport / ID photos
  el.querySelector<HTMLInputElement>('[data-id-on]')!.onchange = (e) => {
    p.idDocs.enabled = (e.target as HTMLInputElement).checked;
    ctx.save();
  };
  el.querySelector<HTMLTextAreaElement>('[data-id-note]')!.oninput = (e) => {
    p.idDocs.note = (e.target as HTMLTextAreaElement).value;
    ctx.save();
  };
}
