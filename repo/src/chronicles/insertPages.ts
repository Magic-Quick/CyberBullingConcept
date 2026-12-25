/** The pages of the inserts weigh up to 12 MB. They are fetched ahead and opened from memory: a page that is still
 *  on its way holds the clock of the film. */
type Cache = Map<string, string>;
const pages = new Map<string, Promise<string>>();

const load = async (src: string): Promise<string> => {
  const url = new URL('../../' + src, location.href).href;
  const prepared = (window.parent as Window & { oscarMedia?: Cache }).oscarMedia?.get(url);
  const response = await fetch(prepared ?? url);
  if (!response.ok) throw Error(String(response.status));
  // A page from memory has no address of its own: neither for its script nor for the mark that it is a part of the film.
  const html = (await response.text()).replace('src="insert.js"', `data-film src="${new URL('insert.js', url).href}"`);
  if (!html.includes('data-film')) throw Error('Not an insert');
  return URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
};

/** The address to open. Without the fetched copy it is the page itself. */
export function insertPage(src: string): Promise<string> {
  let page = pages.get(src);
  if (!page) {
    page = load(src);
    pages.set(src, page);
    page.catch(() => pages.delete(src));
  }
  return page.catch(() => new URL('../../' + src + '?film=1', location.href).href);
}

/** One after another, so that the film itself keeps most of the connection. */
export async function preloadInserts(sources: string[]): Promise<void> {
  for (const src of sources) await insertPage(src);
}
