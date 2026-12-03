/**
 * Every asset is loaded through a logical id (§8.4). Swap an asset by changing one entry.
 * `url` is relative to the site root (relative paths only). `fit` scales the model uniformly so
 * its largest horizontal side matches the given metres. Entries without `url` render as
 * placeholders (flat colour primitive + PH tint) built by the renderer.
 * `lazy` assets load after gameplayStart (initial download budget, §8.5).
 */
export type AssetCategory = 'building' | 'shop' | 'prop' | 'vehicle' | 'weapon' | 'character' | 'pickup' | 'sfx' | 'music' | 'ui';

export interface ModelAsset {
  id: string;
  category: AssetCategory;
  url?: string;
  fit?: number;
  /** Extra Y rotation (radians) so the model's front faces local +Z. */
  yaw?: number;
  lazy?: boolean;
  placeholder: boolean;
  source: string;
  licence: string;
}

const FURKAN = 'Heist Duo Blender source (Furkan / Claude), C:\\RobloxAssets';
const KENNEY = 'Kenney City Kit (kenney.nl)';

const m = (id: string, category: AssetCategory, url: string | undefined, opts: Partial<ModelAsset> & { source: string; licence: string }): ModelAsset => ({
  id, category, placeholder: !url, ...(url ? { url: `assets/models/${url}` } : {}), ...opts,
});

export const MODEL_ASSETS: readonly ModelAsset[] = [
  m('shop.l1', 'shop', 'shop-l2.glb', { fit: 11, source: `${FURKAN} (L2 model reused for L1, PLACEHOLDER)`, licence: 'Owned' , placeholder: true }),
  m('shop.l2', 'shop', 'shop-l2.glb', { fit: 12, source: FURKAN, licence: 'Owned' }),
  m('shop.l3', 'shop', 'shop-l3.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l4', 'shop', 'shop-l4.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l5', 'shop', 'shop-l5.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l6', 'shop', 'shop-l6.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l7', 'shop', 'shop-l7.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l8', 'shop', 'shop-l8.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l9', 'shop', 'shop-l9.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('shop.l10', 'shop', 'shop-l10.glb', { fit: 13, source: FURKAN, licence: 'Owned', lazy: true }),
  m('building.bank', 'building', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('building.hospital', 'building', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('building.gunshop', 'building', 'gunshop.glb', { fit: 16, source: FURKAN, licence: 'Owned (uses Kenney CC0 colormap)' }),
  m('building.dealership', 'building', 'dealership.glb', { fit: 32, source: FURKAN, licence: 'Owned (uses Kenney CC0 colormap)' }),
  m('landmark.tower', 'building', 'k-skyscraper-d.glb', { fit: 14, source: KENNEY, licence: 'CC0' }),
  ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l, i) =>
    m(`building.filler.${l}`, 'building', i < 5 ? `k-commercial-${l}.glb` : `k-skyscraper-${['a', 'b', 'c'][i - 5]}.glb`, { fit: 16, source: KENNEY, licence: 'CC0' })),
  m('prop.palm.1', 'prop', undefined, { source: 'Procedural palm (renderer)', licence: 'Owned' }),
  m('prop.palm.2', 'prop', undefined, { source: 'Procedural palm (renderer)', licence: 'Owned' }),
  m('prop.palm.3', 'prop', undefined, { source: 'Procedural palm (renderer)', licence: 'Owned' }),
  m('prop.streetlight', 'prop', 'k-light.glb', { fit: 1.6, source: KENNEY, licence: 'CC0' }),
  m('prop.parkingpad', 'prop', 'parkingpad.glb', { fit: 5.2, source: FURKAN, licence: 'Owned (uses Kenney CC0 colormap)' }),
  m('prop.checkout', 'prop', 'checkout.glb', { fit: 3.2, source: FURKAN, licence: 'Owned' }),
  m('prop.ammocrates', 'prop', 'ammocrates.glb', { fit: 1.2, source: FURKAN, licence: 'Owned' }),
  m('prop.leaderboard', 'prop', 'leaderboard.glb', { fit: 5, source: FURKAN, licence: 'Owned', lazy: true }),
  m('props.market', 'prop', undefined, { source: 'BusinessProps.glb split pending', licence: 'Owned' }),
  m('props.bookstore', 'prop', undefined, { source: 'BusinessProps.glb split pending', licence: 'Owned' }),
  m('props.tech', 'prop', undefined, { source: 'BusinessProps.glb split pending', licence: 'Owned' }),
  m('pickup.moneybag', 'pickup', 'moneybag.glb', { fit: 0.75, source: FURKAN, licence: 'Owned' }),
  m('vehicle.sedan', 'vehicle', undefined, { source: 'Procedural car (renderer)', licence: 'Owned' }),
  m('vehicle.pickup', 'vehicle', undefined, { source: 'Procedural car (renderer)', licence: 'Owned' }),
  m('vehicle.sports', 'vehicle', undefined, { source: 'Procedural car (renderer)', licence: 'Owned' }),
  m('vehicle.van', 'vehicle', undefined, { source: 'Procedural car (renderer)', licence: 'Owned' }),
  m('weapon.pistol', 'weapon', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('weapon.smg', 'weapon', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('weapon.shotgun', 'weapon', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('weapon.rifle', 'weapon', undefined, { source: 'Procedural (renderer)', licence: 'Owned' }),
  m('character.blocky', 'character', undefined, { source: 'Procedural blocky humanoid (renderer)', licence: 'Owned' }),
];

export interface SoundAsset { id: string; kind: 'sfx' | 'music'; synth: string; placeholder: boolean; source: string; licence: string }

/** Placeholder audio: short generated tones (Web Audio synth recipes in audio/). */
export const SOUND_ASSETS: readonly SoundAsset[] = [
  'sfx.gunshot.pistol', 'sfx.gunshot.smg', 'sfx.gunshot.shotgun', 'sfx.gunshot.rifle', 'sfx.hit', 'sfx.kill', 'sfx.cash', 'sfx.ui.click',
  'sfx.rob.tick', 'sfx.rob.done', 'sfx.alarm', 'sfx.jump', 'sfx.car.door', 'sfx.reload', 'sfx.empty', 'sfx.upgrade', 'sfx.quest',
].map((id) => ({ id, kind: 'sfx' as const, synth: id, placeholder: true, source: 'Generated tone (Web Audio)', licence: 'Owned' }));

export const MODEL_BY_ID: ReadonlyMap<string, ModelAsset> = new Map(MODEL_ASSETS.map((a) => [a.id, a]));
