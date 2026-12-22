// What the live game can run, and which theme pack it uses.
// Designers' pack goes here: replace the import with ../themes/<id>/theme.mjs.
import theme from '../themes/neutral/theme.mjs?v=ny46';
import pixel from '../pixel/logic.mjs?v=ny46';
import standup from '../standup/logic.mjs?v=ny46';

export { theme };
export const PLUGINS = { pixel, standup };
