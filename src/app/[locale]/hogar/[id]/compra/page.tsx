import Toast from '@/components/Toast';
import { InstantShopTick, ShopAddForm, ShopDelete } from '@/components/Instant';
import EmptyState from '@/components/EmptyState';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import OfflineShopping from '@/components/OfflineShopping';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import { loadHouseholdContext } from '@/lib/context';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import {
  addShoppingItem, archiveShoppingList, checkShoppingItem, setListShared, clearCheckedItems, createShoppingList, deleteShoppingItem,
} from '../../planner-actions';

export const dynamic = 'force-dynamic';
type List = { id: string; name: string; status: string };
type Item = { id: string; list_id: string; name: string; quantity: string | null; checked: boolean; checked_by: string | null };

export default async function ShoppingPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; info?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const { supabase, members, myRole, overrides } = await loadHouseholdContext(locale, id);
  const canCreate = can(myRole, 'shopping', 'create', overrides);
  const canEdit = can(myRole, 'shopping', 'edit', overrides);
  const canCheck = can(myRole, 'shopping', 'confirm', overrides);
  // Listas, artículos, listas compartidas y listas enlazadas no dependen entre sí.
  const [{ data: lr }, { data: ir }, { data: shr }, linkedPart] = await Promise.all([
    supabase.from('shopping_lists').select('id, name, status').eq('household_id', id).order('created_at'),
    supabase.from('shopping_items').select('id, list_id, name, quantity, checked, checked_by')
      .eq('household_id', id).order('created_at'),
    canEdit ? supabase.from('shopping_lists').select('id').eq('household_id', id).eq('shared', true) : Promise.resolve({ data: [] }),
    (async () => {
      const { data: llr } = await supabase.from('shopping_lists').select('id, name, household_id')
        .neq('household_id', id).eq('shared', true).eq('status', 'active');
      const lists = (llr ?? []) as Array<{ id: string; name: string; household_id: string }>;
      const { data: lir } = lists.length
        ? await supabase.from('shopping_items').select('id, list_id, name, quantity, checked').in('list_id', lists.map((x) => x.id)).order('created_at')
        : { data: [] };
      return { lists, items: lir ?? [] };
    })(),
  ]);
  const lists = (lr ?? []) as List[];
  const items = (ir ?? []) as Item[];
  const sharedIds = new Set(((shr ?? []) as Array<{ id: string }>).map((x) => x.id));
  const linkedLists = linkedPart.lists;
  const linkedItems = linkedPart.items as Array<{ id: string; list_id: string; name: string; quantity: string | null; checked: boolean }>;
  const who = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const err = pick(ERROR_CODES, sp.error);
  const inf = pick(INFO_CODES, sp.info);
  const h = (rid?: string) => (
    <>
      <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="compra" />
      {rid && <input type="hidden" name="id" value={rid} />}
    </>
  );
  const renderList = (l: List) => {
    const its = items.filter((i) => i.list_id === l.id);
    const open = its.filter((i) => !i.checked);
    const done = its.filter((i) => i.checked);
    return (
      <section className="card" key={l.id}>
        <div className="list-head"><h2>{l.name}</h2>{open.length > 0 && <span className="count-pill">{t('shop.pending', { n: open.length })}</span>}</div>
        {its.length === 0 ? <p><small>{t('shop.empty')}</small></p> : (
          <ul className="list shop-list">
            {[...open, ...done].map((i) => (
              <li key={i.id} className={i.checked ? 'done' : undefined}>
                <div className="shop-row">
                  {canCheck ? (
                    <InstantShopTick key={`${i.id}-${i.checked}`} id={i.id} checked={i.checked} label={i.name} fallback={checkShoppingItem}>{h(i.id)}</InstantShopTick>
                  ) : <span className="shop-tick" aria-hidden="true"><span className="shop-box">{i.checked ? '✓' : ''}</span></span>}
                  <span className="shop-name">
                    <span className={i.checked ? 'struck' : undefined}>{i.name}</span>
                    {i.checked && i.checked_by && <small className="shop-by">{t('shop.boughtBy', { name: who(i.checked_by) })}</small>}
                  </span>
                  {i.quantity && <span className="qty-pill">{i.quantity}</span>}
                  {canEdit && (
                    <ShopDelete id={i.id} label={`${t('shop.delete')}: ${i.name}`} fallback={deleteShoppingItem}>{h(i.id)}</ShopDelete>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {l.status === 'active' && canCreate && (
          <ShopAddForm
            list={l.id}
            itemsKey={its.map((i) => i.id).join(',')}
            labels={{ item: t('shop.item'), qty: t('shop.qty'), add: t('shop.add'), saving: t('app.saving') }}
            fallback={addShoppingItem}
          >{h()}</ShopAddForm>
        )}
        {canEdit && (
          <div className="inline">
            {done.length > 0 && <form action={clearCheckedItems}>{h(l.id)}<button data-confirm={t('confirm.sure')} className="link" type="submit">{t('shop.clear')}</button></form>}
            {l.status === 'active' && (
              <form action={setListShared}>{h(l.id)}
                <button className="link" name="shared" value={sharedIds.has(l.id) ? 'false' : 'true'} type="submit">{sharedIds.has(l.id) ? t('links.unshareList') : t('links.shareList')}</button>
              </form>
            )}
            <form action={archiveShoppingList}>{h(l.id)}<input type="hidden" name="archived" value={l.status === 'active' ? 'yes' : 'no'} />
              <button className="link" type="submit">{l.status === 'active' ? t('shop.archive') : t('shop.restore')}</button></form>
          </div>
        )}
      </section>
    );
  };
  const active = lists.filter((l) => l.status === 'active');
  const archived = lists.filter((l) => l.status === 'archived');

  return (
    <>
      <HouseholdTabs id={id} current="compra" role={myRole} overrides={overrides} />
      <OfflineShopping labels={{ offline: t.raw('shop.offlineBanner.offline') as string, pending: t.raw('shop.offlineBanner.pending') as string, syncing: t.raw('shop.offlineBanner.syncing') as string }} />
      <section className="card">
        <h1>{t('shop.title')}</h1>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {lists.length === 0 && <EmptyState text={t('shop.none')} kind="shopping">{canCreate && <a href="#nueva-lista" className="button">+ {t('shop.firstCta')}</a>}</EmptyState>}
        {canCreate && (
          <HashDetails id="nueva-lista" className="section"><summary>{t('shop.createList')}</summary>
          <form action={createShoppingList} className="inline">{h()}
            <input name="name" placeholder={t('shop.listName')} aria-label={t('shop.listName')} required maxLength={80} />
            <button className="button" type="submit">{t('shop.createList')}</button>
          </form>
          </HashDetails>
        )}
      </section>
      {active.map(renderList)}
      {linkedLists.map((ll) => (
        <section className="card" key={ll.id}>
          <h2>{ll.name} <small>· {t('links.sharedWithYou')}</small></h2>
          <ul className="list">
            {linkedItems.filter((i) => i.list_id === ll.id).map((i) => (
              <li key={i.id} className={i.checked ? 'done' : undefined}>
                <div className="shop-row">
                  <span className="shop-tick" aria-hidden="true"><span className="shop-box">{i.checked ? '✓' : ''}</span></span>
                  <span className="shop-name"><span className={i.checked ? 'struck' : undefined}>{i.name}</span>{i.quantity && <span className="shop-qty"> · {i.quantity}</span>}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {archived.length > 0 && <details><summary>{t('shop.archived')}</summary>{archived.map(renderList)}</details>}
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('shop.title') };
}
