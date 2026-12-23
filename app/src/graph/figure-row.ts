/** One star figure as tools/make_figures.py packs it: id, name, fame (1 is most famous), size in degrees from the middle to
 *  the furthest star, stars as x, y (thousandths of that, y up, east on the left) and magnitude in hundredths, and lines as
 *  pairs of star numbers. */
export type FigureRow = readonly [id: string, name: string, rank: number, span: number, stars: readonly number[], lines: readonly number[]];
