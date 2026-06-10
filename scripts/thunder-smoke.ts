/**
 * Live smoke test for the unofficial Thunder API — run this on a machine with
 * normal internet access to confirm the API still behaves as the client expects:
 *
 *   npm run smoke              # uses the default library key (ebccls)
 *   npm run smoke -- lapl      # any other libby key
 *   npm run smoke -- ebccls "the martian"
 */
import { getLibrary, searchLibrary, getAvailability, coverUrl, libbyTitleUrl } from '../src/server/lib/thunder.js';

const libbyKey = process.argv[2] ?? 'ebccls';
const query = process.argv[3] ?? 'project hail mary';

function fail(step: string, err: unknown): never {
  console.error(`\n❌ FAILED at ${step}:`, err instanceof Error ? err.message : err);
  process.exit(1);
}

console.log(`\n— Thunder smoke test: library "${libbyKey}", query "${query}" —\n`);

// 1. Validate the library key
let library;
try {
  library = await getLibrary(libbyKey);
  console.log(`✅ Library key valid: "${library.name}" (websiteId ${library.websiteId ?? '?'})`);
} catch (err) {
  fail(`library lookup for "${libbyKey}"`, err);
}

// 2. Search the catalog
let items;
try {
  items = await searchLibrary(libbyKey, query, 5);
  if (items.length === 0) throw new Error('search returned zero items — try another query');
  console.log(`✅ Search returned ${items.length} item(s):`);
  for (const item of items) {
    console.log(`   • [${item.id}] ${item.title} — ${item.firstCreatorName ?? '?'} (cover: ${coverUrl(item) ? 'yes' : 'no'})`);
  }
} catch (err) {
  fail('catalog search', err);
}

// 3. Batch availability
try {
  const ids = items.slice(0, 3).map((i) => i.id);
  const avail = await getAvailability(libbyKey, ids);
  console.log(`✅ Batch availability for ${ids.length} title(s):`);
  for (const a of avail) {
    const title = items.find((i) => i.id === a.titleId)?.title ?? a.titleId;
    console.log(
      `   • ${title}: ${
        a.isAvailable
          ? 'AVAILABLE NOW'
          : a.inCatalog
            ? `wait ~${a.estimatedWaitDays ?? '?'}d, ${a.holdsCount ?? '?'} holds, ${a.ownedCopies ?? '?'} copies`
            : 'not in catalog'
      }`,
    );
  }
} catch (err) {
  fail('batch availability', err);
}

console.log(`\n🔗 Deep link for the first result:\n   ${libbyTitleUrl(libbyKey, items[0].id)}`);
console.log('\n✅ All Thunder endpoints behave as expected.\n');
