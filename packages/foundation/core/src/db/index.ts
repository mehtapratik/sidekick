/** Safe entry point: every user-data query runs inside withRLS. */
export {
   withRLS,
   withUserLock,
   type RlsTx,
   type TxContext,
   type TxContextWork,
   type RlsOptions,
} from './rls';
export { requireRow } from './rows';
