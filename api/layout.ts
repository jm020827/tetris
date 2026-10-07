import { database } from '../server/database.ts';
import { createSharedApi } from '../server/shared-api.ts';

export default { fetch: createSharedApi(database) };
