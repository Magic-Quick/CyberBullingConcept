// Tolya has the floor while his stage frame is on the host's screen: the last
// words of the lord before him and the whole live pause until «Продолжить».
// ny_oscar_tolya_table is another picture: his award, nobody speaks there.
const isTolya = (img) => /\/ny_oscar_tolya[-.]/.test(img?.getAttribute('src') ?? '');

export function tolyaOnStage(doc) {
  const overlay = doc?.querySelector('.chronicles-overlay');
  const held = overlay && !overlay.hidden && overlay.querySelector('.host-picture');
  return isTolya(held || doc?.querySelector('img.chronicles-frame:not(.chronicles-previous-picture)'));
}
