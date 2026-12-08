import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { presentConversation } from '../src/lib/presentation.js';
import { publicDocument, applyPendingEdit, applyReview } from './store.js';

function newDocument(input, status = 'pending') {
  return { ...input, id: input.id || randomUUID(), status,
    created_at: input.created_at || new Date().toISOString(), turn_count: input.messages.length };
}
function values(row) {
  return [row.id, row.slug, row.status, row.featured ? 1 : 0, row.created_at, row];
}
const insert = 'INSERT INTO dialogues.conversations(id,slug,status,featured,created_at,document) VALUES($1,$2,$3,$4,$5,$6)';

export function postgresStore(connectionString) {
  const pool = new Pool({connectionString, max: 6, statement_timeout: 10000});
  async function write(fn) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // Review can change several sibling slugs together. Serialize submissions and reviews at this boundary.
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('dialogues.writer',0))");
      const result = await fn(c);
      await c.query('COMMIT');
      return result;
    } catch (e) { await c.query('ROLLBACK'); throw e; }
    finally { c.release(); }
  }
  async function raw(slug, c = pool) {
    return (await c.query('SELECT document FROM dialogues.conversations WHERE slug=$1',[slug])).rows[0]?.document || null;
  }
  async function published(slug = null) {
    // Resolve version links under the same snapshot as the page. Unpublishing a sibling withdraws its link.
    return (await pool.query(`SELECT c.document,
      ARRAY(SELECT p.slug FROM dialogues.conversations p WHERE p.status='published'
        AND p.slug IN (SELECT value FROM jsonb_each_text(coalesce(c.document->'versions','{}'::jsonb)))) siblings
      FROM dialogues.conversations c WHERE c.status='published' AND ($1::text IS NULL OR c.slug=$1)
      ORDER BY c.featured DESC,c.created_at DESC,c.source_order`,[slug])).rows
      .map(({document,siblings}) => publicDocument(document, s => siblings.includes(s)));
  }
  return {
    engine:'postgres', close:()=>pool.end(), health:()=>pool.query('SELECT 1'),
    sessions:{
      async create(vals) {
        await pool.query('DELETE FROM dialogues.sessions WHERE expires_at<$1',[vals[5]]);
        await pool.query('INSERT INTO dialogues.sessions VALUES($1,$2,$3,$4,$5,$6,$7)',vals);
      },
      async read(id) { return (await pool.query('SELECT * FROM dialogues.sessions WHERE id_hash=$1',[id])).rows[0]; },
      remove:id=>pool.query('DELETE FROM dialogues.sessions WHERE id_hash=$1',[id])
    },
    async save(input,status='pending') {
      const row=newDocument(input,status);
      await write(c=>c.query(insert,values(row)));
      return row;
    },
    readRaw:raw,
    async list({contributor,tag,limit=20,offset=0}={}) {
      return (await published()).filter(r=>(!contributor || r.contributor_name?.toLowerCase()===contributor.toLowerCase())
        && (!tag || r.tags?.includes(tag))).slice(offset,offset+limit);
    },
    async get(slug,includePending=false) {
      const row=includePending ? await raw(slug) : (await published(slug))[0];
      return row ? presentConversation(row) : null;
    },
    async byStatus(status) {
      return (await pool.query('SELECT document FROM dialogues.conversations WHERE status=$1 ORDER BY created_at DESC,source_order',[status])).rows.map(r=>r.document);
    },
    async bySubmitter(sub) {
      return (await pool.query("SELECT document FROM dialogues.conversations WHERE document#>>'{submitted_by,sub}'=$1 ORDER BY created_at DESC,source_order",[sub])).rows.map(r=>r.document);
    },
    async updatePending(slug,sub,body) {
      return write(async c=>{
        const row=await raw(slug,c);
        if (!row || row.submitted_by?.sub!==sub) return {error:'not_found'};
        if (row.status!=='pending') return {error:'not_editable'};
        applyPendingEdit(row,body);
        await c.query('UPDATE dialogues.conversations SET document=$2 WHERE slug=$1',[slug,row]);
        return {row};
      });
    },
    async review(slug,input) {
      return write(async c=>{
        const row=await raw(slug,c);
        if (!row) return {error:'not_found'};
        const index=(await c.query("SELECT slug,status FROM dialogues.conversations")).rows;
        const known=new Map(index.map(e=>[e.slug,e.status]));
        const siblings=(await c.query(`SELECT document FROM dialogues.conversations
          WHERE slug!=$1 AND status='published' AND document#>>'{versions,full}'=$1`,[slug])).rows.map(r=>r.document);
        const wasPublic=row.status==='published', priorVersions=Object.values(row.versions || {});
        const changed=new Map();
        const now=new Date().toISOString();
        const result=applyReview(row,input,{
          now,
          publishedSiblings:()=>siblings,
          save:newDocument,
          writeRaw:r=>changed.set(r.slug,r),
          uniqueSlug(base){let slug=base;for(let n=2;known.has(slug);n++) slug=base+'-'+n;return slug;},
          finish(rows) {
            const slugs=new Set(rows.map(r=>r.slug));
            if (wasPublic!==(row.status==='published')) for (const s of priorVersions) {
              const status=changed.get(s)?.status ?? known.get(s);
              if (s!==row.slug && status==='published') slugs.add(s);
            }
            return {rows,syncSlugs:[...slugs]};
          }
        });
        if (result.error) return result;
        for (const doc of changed.values()) {
          await c.query(insert+' ON CONFLICT(id) DO UPDATE SET status=excluded.status,featured=excluded.featured,document=excluded.document',values(doc));
        }
        for(const item of result.syncSlugs) {
          await c.query(`INSERT INTO dialogues.noos_sync(slug,digest,state,updated_at) VALUES($1,$2,'pending',$3)
            ON CONFLICT(slug) DO UPDATE SET digest=excluded.digest,state='pending',error=NULL,updated_at=excluded.updated_at`,[item,randomUUID(),now]);
        }
        return result;
      });
    },
    async syncStatus(slug) {
      return (await pool.query('SELECT node_id,digest,state,error,updated_at FROM dialogues.noos_sync WHERE slug=$1',[slug])).rows[0] || null;
    }
  };
}
