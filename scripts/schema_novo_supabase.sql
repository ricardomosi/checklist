-- ============================================================
-- ESQUEMA COMPLETO DO BANCO CHECKLIST JPATRÍCIO METAIS
-- Projeto destino: hvovofesrjabuycorwok (South America - São Paulo)
-- Atualizado com checklist_customizado e índices de performance/egress
-- ============================================================

-- 1. Extensões
create extension if not exists "uuid-ossp";

-- 2. Tabela de Máquinas / Frota
create table if not exists public.maquinas (
    id uuid primary key default gen_random_uuid(),
    codigo text unique not null,
    nome text,
    tipo text,
    modelo text,
    ano integer,
    horimetro_atual numeric default 0,
    horimetro_ultima_preventiva numeric default 0,
    intervalo_preventiva_horas numeric default 250,
    status_operacional text default 'disponivel',
    operador_atual text,
    unidade text default 'Matriz',
    categoria text,
    placa text,
    chassi text,
    km_atual numeric default 0,
    km_ultima_preventiva numeric default 0,
    intervalo_km numeric default 10000,
    tipo_controle text default 'horimetro',
    marca text,
    observacoes_tecnicas text,
    foto_url text,
    especificacoes_insumos jsonb default '{}'::jsonb,
    checklist_customizado jsonb default '[]'::jsonb,
    created_at timestamptz default now(),
    updated_at timestamptz default now()
);

alter table public.maquinas
    add column if not exists checklist_customizado jsonb default '[]'::jsonb;

create index if not exists idx_maquinas_codigo on public.maquinas (codigo);
create index if not exists idx_maquinas_unidade on public.maquinas (unidade);

-- 3. Tabela de Especificações de Máquinas (Filtros, Peças, Fotos, Defeitos Resolvidos e Ajuste de Horímetro)
create table if not exists public.maquina_especificacoes (
    id uuid primary key default gen_random_uuid(),
    maquina_id uuid references public.maquinas(id) on delete cascade,
    categoria text,
    item_nome text,
    codigo_fabricante text,
    especificacao text,
    quantidade_por_troca numeric,
    unidade text,
    fornecedor_preferencial text,
    created_at timestamptz default now()
);

create index if not exists idx_maquina_specs_maquina_id on public.maquina_especificacoes (maquina_id);
create index if not exists idx_maquina_specs_categoria on public.maquina_especificacoes (categoria);

-- 4. Tabela de Operadores
create table if not exists public.operadores (
    id uuid primary key default gen_random_uuid(),
    nome text not null,
    ativo boolean default true,
    foto_url text,
    equipamento_padrao text,
    cargo text default 'Operador',
    created_at timestamptz default now()
);

create index if not exists idx_operadores_nome on public.operadores (nome);

-- 5. Tabela de Checklists
create table if not exists public.checklists (
    id uuid primary key default gen_random_uuid(),
    maquina_id uuid references public.maquinas(id) on delete set null,
    tipo_checklist text,
    empilhadeira text,
    operador text,
    horimetro numeric,
    cilindros_elevacao text,
    cilindros_inclinacao text,
    mangueiras_conexoes text,
    estado_lanternas text,
    buzina_sirene text,
    funcionamento_painel text,
    nivel_oleo_motor text,
    vazamentos_motor_caixa text,
    nivel_arrefecimento text,
    mangotes_agua text,
    radiador text,
    freio_servico text,
    freio_estacionamento text,
    parafusos_pneu text,
    estado_pneus text,
    cilindros_direcao text,
    respostas_customizadas jsonb default '{}'::jsonb,
    tem_problema boolean default false,
    resumo_ia text,
    status_ia text,
    categoria text,
    tipo_maquina text,
    unidade text,
    observacao_texto text,
    created_at timestamptz default now()
);

create index if not exists idx_checklists_created_at_desc on public.checklists (created_at desc);
create index if not exists idx_checklists_empilhadeira_created on public.checklists (empilhadeira, created_at desc);
create index if not exists idx_checklists_maquina_created on public.checklists (maquina_id, created_at desc);

-- 6. Tabela de Observações e Áudios dos Checklists
create table if not exists public.checklist_observacoes (
    id uuid primary key default gen_random_uuid(),
    checklist_id uuid references public.checklists(id) on delete cascade,
    ordem integer default 1,
    texto_original text,
    texto_corrigido_ia text,
    audio_url text,
    created_at timestamptz default now()
);

create index if not exists idx_chk_obs_checklist_id on public.checklist_observacoes (checklist_id);

-- 7. Tabela de Ordens de Manutenção (OS)
create table if not exists public.ordens_manutencao (
    id uuid primary key default gen_random_uuid(),
    numero_os serial unique,
    maquina_id uuid references public.maquinas(id) on delete set null,
    maquina_nome text,
    tipo text default 'corretiva',
    origem text default 'manual',
    checklist_id uuid references public.checklists(id) on delete set null,
    chamado_id uuid,
    titulo text,
    descricao text,
    prioridade text default 'media',
    status text default 'aberta',
    pecas_necessarias jsonb default '[]'::jsonb,
    horimetro_na_os numeric,
    data_prevista text,
    data_conclusao text,
    responsavel_mecanico text,
    custo_estimado numeric,
    custo_real numeric,
    observacoes_finais text,
    created_at timestamptz default now(),
    updated_at timestamptz default now()
);

create index if not exists idx_os_created_at_desc on public.ordens_manutencao (created_at desc);
create index if not exists idx_os_maquina_id on public.ordens_manutencao (maquina_id);
create index if not exists idx_os_status on public.ordens_manutencao (status);

-- 8. Tabela de Chamados SOS de Emergência
create table if not exists public.chamados_emergencia (
    id uuid primary key default gen_random_uuid(),
    maquina_id uuid references public.maquinas(id) on delete set null,
    maquina_nome text,
    operador text,
    audio_url text,
    texto_transcrito text,
    gravidade text default 'alta',
    status text default 'pendente',
    atendido_por text,
    resolvido_em timestamptz,
    created_at timestamptz default now()
);

create index if not exists idx_chamados_created_at_desc on public.chamados_emergencia (created_at desc);

-- 9. Políticas de Segurança (Row Level Security - RLS)
alter table public.maquinas enable row level security;
alter table public.maquina_especificacoes enable row level security;
alter table public.operadores enable row level security;
alter table public.checklists enable row level security;
alter table public.checklist_observacoes enable row level security;
alter table public.ordens_manutencao enable row level security;
alter table public.chamados_emergencia enable row level security;

drop policy if exists "Anon full access maquinas" on public.maquinas;
drop policy if exists "Anon full access maquina_especificacoes" on public.maquina_especificacoes;
drop policy if exists "Anon full access operadores" on public.operadores;
drop policy if exists "Anon full access checklists" on public.checklists;
drop policy if exists "Anon full access checklist_observacoes" on public.checklist_observacoes;
drop policy if exists "Anon full access ordens_manutencao" on public.ordens_manutencao;
drop policy if exists "Anon full access chamados_emergencia" on public.chamados_emergencia;

create policy "Anon full access maquinas" on public.maquinas for all using (true) with check (true);
create policy "Anon full access maquina_especificacoes" on public.maquina_especificacoes for all using (true) with check (true);
create policy "Anon full access operadores" on public.operadores for all using (true) with check (true);
create policy "Anon full access checklists" on public.checklists for all using (true) with check (true);
create policy "Anon full access checklist_observacoes" on public.checklist_observacoes for all using (true) with check (true);
create policy "Anon full access ordens_manutencao" on public.ordens_manutencao for all using (true) with check (true);
create policy "Anon full access chamados_emergencia" on public.chamados_emergencia for all using (true) with check (true);

-- 10. Criação dos Buckets de Armazenamento no Storage
insert into storage.buckets (id, name, public)
values
    ('fotos-equipamentos', 'fotos-equipamentos', true),
    ('fotos-operadores', 'fotos-operadores', true),
    ('checklist-audios', 'checklist-audios', true)
on conflict (id) do nothing;

drop policy if exists "Public Access Storage fotos-equipamentos" on storage.objects;
drop policy if exists "Public Access Storage fotos-operadores" on storage.objects;
drop policy if exists "Public Access Storage checklist-audios" on storage.objects;

create policy "Public Access Storage fotos-equipamentos" on storage.objects for all using (bucket_id = 'fotos-equipamentos') with check (bucket_id = 'fotos-equipamentos');
create policy "Public Access Storage fotos-operadores" on storage.objects for all using (bucket_id = 'fotos-operadores') with check (bucket_id = 'fotos-operadores');
create policy "Public Access Storage checklist-audios" on storage.objects for all using (bucket_id = 'checklist-audios') with check (bucket_id = 'checklist-audios');

-- 11. Garante sequência de OS após #51 do backup
alter sequence if exists public.ordens_manutencao_numero_os_seq restart with 52;

-- 12. Permissões explícitas para roles da API (PostgREST anon / authenticated / service_role)
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all privileges on all tables in schema public to postgres, anon, authenticated, service_role;
grant all privileges on all sequences in schema public to postgres, anon, authenticated, service_role;
grant all privileges on all functions in schema public to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
