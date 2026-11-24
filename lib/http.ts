export const json = (data: unknown, status = 200) => Response.json(data, { status });

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

/** Quem está agindo pela interface web (na demo não há login). */
export const WEB_USER = { actor: "Você", channel: "web" };
