# Postgres local (Fase 0)

O produto vai sair do SQLite da demo para **Postgres 16 com RLS por empresa** (`docs/plano.md`,
seções 3 e 5). Este é o banco de desenvolvimento. **A demo ainda não usa:** ela continua no SQLite e
roda sem Docker.

## Subir e parar

Precisa de Docker com o plugin `compose`.

```bash
pnpm db:up      # sobe o Postgres 16 e espera ele ficar pronto (docker compose up --detach --wait)
pnpm db:down    # para o container; os dados ficam no volume prumo-pg
```

Para ver os logs em primeiro plano, use `docker compose up postgres`.

Conectar: `postgres://prumo:prumo@127.0.0.1:5432/prumo` (ou `docker compose exec postgres psql -U prumo`).

## Configurar

Os valores padrão servem para desenvolvimento. Para mudar usuário, senha, nome do banco ou porta,
crie um `.env` na **raiz** do repositório (o `docker compose` lê esse arquivo) com as variáveis
`POSTGRES_*` do `.env.example`. O `.env` não vai para o git.

A porta só escuta em `127.0.0.1`: o banco não fica exposto na rede.

## Começar do zero

```bash
docker compose down --volumes   # apaga o volume prumo-pg e todos os dados dele
pnpm db:up
```
