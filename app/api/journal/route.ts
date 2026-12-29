// The public edition has no journal database and accepts no personal records.
export function GET(){return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}})}
export const POST=GET;
