/** Return the first row of a query result, or throw when the query returned none. */
export function requireRow<Row>(rows: readonly Row[]): Row {
   const [row] = rows;
   if (row === undefined) {
      throw new Error(
         'Expected the query to return a row, but it returned none.',
      );
   }
   return row;
}
