// Clube Digital · roteador + API (Cloudflare Pages, modo avançado)
// seuapp.net / www / agenciapublique / clubedigital -> site do Clube Digital
// <cliente>.seuapp.net -> app de agendamento ; /admin -> painel do dono ; /api/cron -> lembretes automáticos
const ROOT = 'seuapp.net';
const AGENCIA = ['www', 'agenciapublique', 'clubedigital'];
const APPS_PROPRIOS = ['abarbearia']; // clientes com app exclusivo (arquivo próprio)
const SESS_DAYS = 30;
const PLANO_NIVEL = { start: 1, essencial: 2, profissional: 3, premium: 4 };
const LIMITE_PROS = { 1: 1, 2: 3, 3: 8, 4: 999 };
// recursos e o plano mínimo que já inclui cada um (a agência pode liberar avulso por loja)
const REC = { produtos: 2, pagamentos: 2, reativar: 2, caixa: 2, comissoes: 2, estoque: 2, contas: 2, assinaturas: 2, relatorios: 2, avisos: 3, fidelidade: 3, espera: 3, metas: 4, ia: 4, campanhas: 4 };
const temR = (neg, k) => { const ex = extrasDe(neg); if (ex.semRecursos.includes(k)) return false; return (PLANO_NIVEL[neg.plano] || 1) >= (REC[k] || 1) || ex.recursos.includes(k); };
const limPros = neg => extrasDe(neg).limitePros || LIMITE_PROS[PLANO_NIVEL[neg.plano] || 1];
const IA_MODELOS = ['@cf/zai-org/glm-4.7-flash', '@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct'];

/* ================================================================== */
/* Banco                                                               */
/* ================================================================== */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS negocios(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, slogan TEXT DEFAULT '', tipo TEXT DEFAULT '', cidade TEXT DEFAULT '', endereco TEXT DEFAULT '', whatsapp TEXT DEFAULT '', instagram TEXT DEFAULT '', avaliar_google TEXT DEFAULT '', capa TEXT DEFAULT '', logo TEXT DEFAULT '', plano TEXT DEFAULT 'start', passo INTEGER DEFAULT 30, dias_antecedencia INTEGER DEFAULT 60, horario TEXT DEFAULT '{}', modelos TEXT DEFAULT '', extras TEXT DEFAULT '{}', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS profissionais(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, cargo TEXT DEFAULT '', bio TEXT DEFAULT '', foto TEXT DEFAULT '', ativo INTEGER DEFAULT 1, ordem INTEGER DEFAULT 0, comissao_serv REAL DEFAULT 40, comissao_prod REAL DEFAULT 10)`,
  `CREATE TABLE IF NOT EXISTS servicos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, minutos INTEGER NOT NULL, preco_centavos INTEGER NOT NULL, icone TEXT DEFAULT 'tes', tag TEXT DEFAULT '', ordem INTEGER DEFAULT 0, ativo INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS clientes(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, telefone TEXT NOT NULL, obs TEXT DEFAULT '', nascimento TEXT DEFAULT '', criado_em TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(negocio_id, telefone))`,
  `CREATE TABLE IF NOT EXISTS agendamentos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, cliente_id INTEGER NOT NULL, profissional_id INTEGER, dia TEXT NOT NULL, inicio INTEGER NOT NULL, minutos INTEGER NOT NULL, servicos TEXT NOT NULL, servico_ids TEXT DEFAULT '', total_centavos INTEGER NOT NULL, obs TEXT DEFAULT '', status TEXT DEFAULT 'confirmado', origem TEXT DEFAULT 'app', lembrete INTEGER DEFAULT 0, lembrete_auto INTEGER DEFAULT 0, avaliacao_auto INTEGER DEFAULT 0, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS ag_dia ON agendamentos(negocio_id, dia)`,
  `CREATE TABLE IF NOT EXISTS bloqueios(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, dia TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER NOT NULL, motivo TEXT DEFAULT '', profissional_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS usuarios(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, email TEXT UNIQUE NOT NULL, senha_salt TEXT NOT NULL, senha_hash TEXT NOT NULL, papel TEXT DEFAULT 'dono')`,
  `CREATE TABLE IF NOT EXISTS sessoes(token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, tipo TEXT NOT NULL, endpoint TEXT UNIQUE NOT NULL, p256dh TEXT, auth TEXT, telefone TEXT DEFAULT '', usuario_id INTEGER, titulo TEXT DEFAULT '', corpo TEXT DEFAULT '', url TEXT DEFAULT '/', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS arquivos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, mime TEXT NOT NULL, dados BLOB NOT NULL, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS produtos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, preco_c INTEGER DEFAULT 0, custo_c INTEGER DEFAULT 0, estoque INTEGER DEFAULT 0, estoque_min INTEGER DEFAULT 0, ativo INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS formas_pag(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, taxa REAL DEFAULT 0, ativo INTEGER DEFAULT 1, ordem INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS vendas(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, dia TEXT NOT NULL, hora INTEGER DEFAULT 0, cliente_id INTEGER, profissional_id INTEGER, agendamento_id INTEGER, forma_id INTEGER, subtotal_c INTEGER NOT NULL, desconto_c INTEGER DEFAULT 0, total_c INTEGER NOT NULL, taxa_c INTEGER DEFAULT 0, obs TEXT DEFAULT '', status TEXT DEFAULT 'ok', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS vd_dia ON vendas(negocio_id, dia)`,
  `CREATE TABLE IF NOT EXISTS venda_itens(id INTEGER PRIMARY KEY, venda_id INTEGER NOT NULL, negocio_id INTEGER NOT NULL, tipo TEXT NOT NULL, ref_id INTEGER, nome TEXT NOT NULL, qtd INTEGER DEFAULT 1, preco_c INTEGER NOT NULL, custo_c INTEGER DEFAULT 0, profissional_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS estoque_mov(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, produto_id INTEGER NOT NULL, tipo TEXT NOT NULL, qtd INTEGER NOT NULL, custo_c INTEGER DEFAULT 0, obs TEXT DEFAULT '', dia TEXT NOT NULL, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS despesas(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, descricao TEXT NOT NULL, categoria TEXT DEFAULT 'Outros', valor_c INTEGER NOT NULL, vencimento TEXT NOT NULL, pago INTEGER DEFAULT 0, pago_em TEXT DEFAULT '', recorrente INTEGER DEFAULT 0, obs TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS comissao_lanc(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, profissional_id INTEGER NOT NULL, tipo TEXT NOT NULL, valor_c INTEGER NOT NULL, dia TEXT NOT NULL, obs TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS planos_ass(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, preco_c INTEGER NOT NULL, descricao TEXT DEFAULT '', usos_mes INTEGER DEFAULT 0, ativo INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS assinaturas(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, cliente_id INTEGER NOT NULL, plano_id INTEGER NOT NULL, inicio TEXT NOT NULL, proximo_venc TEXT NOT NULL, status TEXT DEFAULT 'ativa', obs TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ass_pagamentos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, assinatura_id INTEGER NOT NULL, valor_c INTEGER NOT NULL, dia TEXT NOT NULL, forma_id INTEGER, taxa_c INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS fid_resgates(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, cliente_id INTEGER NOT NULL, dia TEXT NOT NULL, premio TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS espera(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, telefone TEXT NOT NULL, dia TEXT NOT NULL, periodo TEXT DEFAULT 'qualquer', servico TEXT DEFAULT '', obs TEXT DEFAULT '', status TEXT DEFAULT 'aguardando', criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS campanhas(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, nome TEXT NOT NULL, segmento TEXT DEFAULT '', mensagem TEXT NOT NULL, total INTEGER DEFAULT 0, enviados INTEGER DEFAULT 0, push_enviados INTEGER DEFAULT 0, criado_em TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS envios(negocio_id INTEGER NOT NULL, tipo TEXT NOT NULL, ref TEXT NOT NULL, PRIMARY KEY(negocio_id, tipo, ref))`
];
// colunas novas em tabelas que já existiam na primeira versão
const MIGRACOES = [
  `ALTER TABLE negocios ADD COLUMN extras TEXT DEFAULT '{}'`,
  `ALTER TABLE profissionais ADD COLUMN comissao_serv REAL DEFAULT 40`,
  `ALTER TABLE profissionais ADD COLUMN comissao_prod REAL DEFAULT 10`,
  `ALTER TABLE clientes ADD COLUMN nascimento TEXT DEFAULT ''`,
  `ALTER TABLE agendamentos ADD COLUMN servico_ids TEXT DEFAULT ''`,
  `ALTER TABLE agendamentos ADD COLUMN lembrete_auto INTEGER DEFAULT 0`,
  `ALTER TABLE agendamentos ADD COLUMN avaliacao_auto INTEGER DEFAULT 0`,
  `ALTER TABLE bloqueios ADD COLUMN profissional_id INTEGER`,
  `ALTER TABLE planos_ass ADD COLUMN servico_id INTEGER`,
  `ALTER TABLE planos_ass ADD COLUMN servico_ids TEXT DEFAULT ''`,
  `ALTER TABLE agendamentos ADD COLUMN nome_cliente TEXT DEFAULT ''`,
  `ALTER TABLE assinaturas ADD COLUMN fixo TEXT DEFAULT ''`,
  `CREATE TABLE IF NOT EXISTS bloq_fixos(id INTEGER PRIMARY KEY, negocio_id INTEGER NOT NULL, dias TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER NOT NULL, motivo TEXT DEFAULT '', profissional_id INTEGER, pulos TEXT DEFAULT '', desde TEXT DEFAULT '')`
];
const HORARIO_PADRAO = { 0: [], 1: [[540, 1020]], 2: [[540, 1020]], 3: [[540, 1020]], 4: [[540, 1020]], 5: [[540, 1020]], 6: [[480, 840]] };
const EXTRAS_PADRAO = {
  auto: { confirmacao: true, lembrete: true, lembreteMin: 60, aniversario: false, aniversarioMsg: 'Feliz aniversário, {nome}! 🎉 A {negocio} te deseja um dia incrível. Venha comemorar com a gente!', avaliacao: false },
  fidelidade: { ativo: false, meta: 10, premio: '1 corte grátis' },
  espera: { ativo: true, avisarAuto: true },
  ia: { ativo: false, nome: 'Assistente', instrucoes: 'Seja simpático, direto e use no máximo 3 frases.', info: '' },
  metas: { mensal: 0, porPro: {} }
};
const VERSAO_SCHEMA = 7;
const ICONES = ['tes', 'nav', 'combo', 'pinc', 'scissors', 'razor', 'brush', 'sparkle', 'star', 'face', 'drop', 'needle', 'leaf', 'hand', 'brow', 'tooth', 'shield', 'brace', 'alert', 'bath', 'paw', 'chat', 'heart', 'video', 'people', 'flame'];

/* ================================================================== */
/* Demonstrações por segmento (seuapp.net/demo/<segmento>)             */
/* ================================================================== */
const SEGMENTOS = ['estetica', 'dentista', 'barbearia', 'pet', 'psicologo', 'tatuador'];
// layouts extras: usam os dados de demonstração do segmento base
const LAYOUTS = { pet2: 'pet', estetica2: 'estetica2', dentista2: 'dentista2', dentista3: 'dentista3', manicure: 'manicure', barbearia2: 'barbearia' };
const temaOk = s => SEGMENTOS.includes(s) || !!LAYOUTS[s];
const H = (dias, a, z, a2, z2) => { const h = {}; for (let d = 0; d < 7; d++) h[d] = dias.includes(d) ? (a2 ? [[a, z], [a2, z2]] : [[a, z]]) : []; return h; };
const DEMOS = {
  estetica: {
    nome: 'Studio Lumière', slogan: 'Estética avançada & bem-estar', tipo: 'Clínica de estética', cidade: 'Goiânia · GO', endereco: 'Av. T-10, 1200 - Setor Bueno - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 480, 1140); h[6] = [[480, 780]]; return h; })(), passo: 30,
    pros: [['Dra. Camila Rocha', 'Biomédica esteta', 'Especialista em rejuvenescimento facial e protocolos de pele.'], ['Juliana Matos', 'Esteticista', 'Drenagem, massagens e tratamentos corporais.']],
    servicos: [['Avaliação facial', 30, 0, 'face', 'Gratuita'], ['Limpeza de pele profunda', 60, 150, 'drop', 'Mais procurado'], ['Peeling de diamante', 40, 120, 'sparkle', ''], ['Microagulhamento', 60, 280, 'needle', ''], ['Drenagem linfática', 60, 110, 'leaf', ''], ['Massagem modeladora', 50, 100, 'hand', ''], ['Design de sobrancelhas', 30, 45, 'brow', '']],
    perfil: { sobre: 'Tratamentos personalizados com tecnologia e um atendimento que acolhe. Cada protocolo começa com uma avaliação feita por especialistas.', registro: '', depoimentos: [['Patrícia M.', 'Minha pele nunca esteve tão bonita. Atendimento impecável do início ao fim.'], ['Larissa S.', 'A drenagem é maravilhosa, saio outra pessoa! Agendar pelo app é muito prático.']] },
    fid: { ativo: true, meta: 8, premio: '1 limpeza de pele' }
  },
  estetica2: {
    nome: 'Clínica Aurora', slogan: 'Estética integrada', tipo: 'Clínica de estética', cidade: 'Goiânia · GO', endereco: 'Rua 9, 1450 - Setor Marista - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 540, 1170); h[6] = [[540, 780]]; return h; })(), passo: 30,
    pros: [['Dra. Marina Duarte', 'Biomédica esteta', 'Une ciência e sensibilidade para tratar a pele sem perder a naturalidade.', '/esx-pro3.webp'], ['Bianca Leal', 'Esteticista facial e corporal', 'Especialista em limpeza de pele, drenagem e protocolos de relaxamento.', '/esx-pro4.webp']],
    servicos: [['Avaliação personalizada', 30, 0, 'face', 'Sem custo'], ['Limpeza de pele profunda', 60, 160, 'drop', 'Favorito'], ['Peeling de diamante', 40, 130, 'sparkle', ''], ['Microagulhamento', 60, 290, 'needle', ''], ['Drenagem linfática', 60, 120, 'leaf', ''], ['Massagem modeladora', 50, 110, 'hand', ''], ['Design de sobrancelhas', 30, 50, 'brow', '']],
    perfil: { titulo: 'Sua pele na melhor fase da vida', sobre: 'Protocolos sob medida, tecnologia de ponta e um cuidado sem pressa. Tudo começa com uma conversa sobre você.', historia: 'Há mais de 10 anos ela acompanha mulheres que querem se cuidar sem exageros. Antes de qualquer procedimento, escuta, avalia e explica cada etapa, para você decidir com segurança e ver resultados que combinam com você.', depoimentos: [['Renata F.', 'Saí da avaliação entendendo minha pele pela primeira vez. Em dois meses a diferença foi enorme.'], ['Camila T.', 'Ambiente lindo e tranquilo. A Bianca tem mãos de fada na drenagem.'], ['Juliana P.', 'Marquei pelo app às 23h e no dia seguinte já estava sendo atendida. Super prático!']] },
    fid: { ativo: true, meta: 8, premio: '1 limpeza de pele' }
  },
  dentista: {
    nome: 'Odonto Sorriso Vivo', slogan: 'Cuidado completo para o seu sorriso', tipo: 'Clínica odontológica', cidade: 'Goiânia · GO', endereco: 'Rua 9, 455 - Setor Oeste - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 480, 720, 840, 1080); h[6] = [[480, 720]]; return h; })(), passo: 30,
    pros: [['Dr. Rafael Nunes', 'Clínico geral · CRO-GO 12.345', 'Prevenção, restaurações e estética dental.'], ['Dra. Bianca Lopes', 'Ortodontista · CRO-GO 23.456', 'Aparelhos fixos e alinhadores invisíveis.']],
    servicos: [['Avaliação odontológica', 30, 0, 'tooth', 'Gratuita'], ['Limpeza e prevenção', 40, 150, 'sparkle', ''], ['Clareamento dental', 60, 450, 'star', 'Mais procurado'], ['Restauração', 50, 200, 'shield', ''], ['Manutenção de aparelho', 30, 120, 'brace', ''], ['Extração simples', 40, 180, 'tooth', ''], ['Urgência / dor de dente', 30, 120, 'alert', '']],
    perfil: { sobre: 'Equipe especializada, equipamentos modernos e atendimento humanizado para toda a família.', registro: 'Resp. técnico: Dr. Rafael Nunes · CRO-GO 12.345', convenios: ['Particular', 'OdontoPrev', 'Uniodonto', 'Amil Dental', 'Bradesco Dental'], depoimentos: [['Marcos A.', 'Perdi o medo de dentista! Equipe atenciosa e consultório impecável.'], ['Renata C.', 'Fiz clareamento e amei o resultado. Super recomendo.']] },
    fid: { ativo: false, meta: 10, premio: '1 limpeza' }
  },
  dentista2: {
    nome: 'Moura Odontologia', slogan: 'Odontologia completa', tipo: 'Clínica odontológica', cidade: 'Goiânia · GO', endereco: 'Av. 85, 1900 - Setor Marista - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 480, 1140); h[6] = [[480, 720]]; return h; })(), passo: 30,
    pros: [['Dr. André Moura', 'Implantodontista · CRO-GO 14.210', 'Implantes e reabilitação oral com planejamento digital.', '/dnx-dm.webp'], ['Dra. Paula Reis', 'Ortodontista · CRO-GO 18.932', 'Aparelhos fixos e alinhadores transparentes.', '/dnx-df3.webp']],
    servicos: [['Avaliação completa', 30, 0, 'tooth', 'Grátis'], ['Limpeza e prevenção', 40, 160, 'sparkle', ''], ['Clareamento a laser', 60, 490, 'star', 'Mais procurado'], ['Restauração estética', 50, 220, 'shield', ''], ['Manutenção de aparelho', 30, 130, 'brace', ''], ['Urgência / dor de dente', 30, 140, 'alert', '']],
    perfil: { sobre: 'Diagnóstico preciso, tecnologia digital e um atendimento que respeita o seu tempo. Do check-up ao implante, tudo em um só lugar.', registro: 'Resp. técnico: Dr. André Moura · CRO-GO 14.210', convenios: ['Particular', 'OdontoPrev', 'Uniodonto', 'Amil Dental', 'SulAmérica Odonto'], depoimentos: [['Felipe A.', 'Fiz meu implante com o Dr. André, zero dor e resultado perfeito. Recomendo de olhos fechados.'], ['Larissa M.', 'Agendei pelo app num domingo à noite e na segunda já estava sendo atendida.'], ['Roberto S.', 'Clínica moderna, pontual e explicam tudo antes de fazer.']] },
    fid: { ativo: false, meta: 10, premio: '1 limpeza' }
  },
  dentista3: {
    nome: 'Sorria Lins', slogan: 'Odontologia & estética do sorriso', tipo: 'Odontologia estética', cidade: 'Goiânia · GO', endereco: 'Rua T-55, 720 - Setor Bueno - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 540, 1140); h[6] = [[540, 780]]; return h; })(), passo: 30,
    pros: [['Dra. Beatriz Lins', 'Dentista estética · CRO-GO 21.408', 'Lentes, clareamento e harmonização do sorriso com olhar delicado.', '/dnx-df2.webp']],
    servicos: [['Avaliação do sorriso', 30, 0, 'tooth', 'Grátis'], ['Limpeza delicada', 40, 150, 'sparkle', ''], ['Clareamento dental', 60, 450, 'star', 'Favorito'], ['Alinhadores invisíveis', 40, 0, 'brace', 'Consulta'], ['Restauração estética', 50, 210, 'shield', ''], ['Atendimento de urgência', 30, 130, 'alert', '']],
    perfil: { sobre: 'Um consultório pensado para você se sentir em paz: atendimento sem pressa, anestesia sem dor e um sorriso que continua sendo seu.', registro: 'Resp. técnica: Dra. Beatriz Lins · CRO-GO 21.408', convenios: ['Particular', 'OdontoPrev', 'Bradesco Dental'], depoimentos: [['Aline R.', 'Morria de medo de dentista e com a Dra. Beatriz foi super tranquilo. Amei meu clareamento!'], ['Gabriela P.', 'Consultório lindo, cheiroso e a doutora é um amor. Já indiquei para toda a família.'], ['Tatiane L.', 'Os alinhadores mudaram meu sorriso e minha autoestima.']] },
    fid: { ativo: false, meta: 10, premio: '1 limpeza' }
  },
  manicure: {
    nome: 'Lumi Nails', slogan: 'Unhas impecáveis, do clássico ao nail art', tipo: 'Nail studio', cidade: 'Goiânia · GO', endereco: 'Rua 15, 330 - Setor Oeste - Goiânia - GO',
    horario: (() => { const h = H([2, 3, 4, 5, 6], 540, 1170); return h; })(), passo: 30,
    pros: [['Luana Prates', 'Nail designer', 'Alongamentos e nail art autoral.'], ['Carol Mendes', 'Manicure e pedicure', 'Cutilagem perfeita e esmaltação que dura.']],
    servicos: [['Manicure tradicional', 40, 35, 'hand', ''], ['Pedicure', 50, 40, 'leaf', ''], ['Mão e pé · combo', 80, 70, 'heart', 'Combo'], ['Esmaltação em gel', 60, 80, 'drop', ''], ['Alongamento em gel', 120, 180, 'star', 'Mais pedido'], ['Manutenção do alongamento', 90, 120, 'sparkle', ''], ['Nail art (por unha)', 15, 10, 'brush', ''], ['Spa dos pés', 50, 60, 'leaf', '']],
    perfil: { sobre: 'Um cantinho para você desacelerar enquanto cuidamos das suas mãos e pés com técnica, higiene e muito capricho.', depoimentos: [['Paula V.', 'Meu alongamento durou quase um mês perfeito. A Luana é uma artista!'], ['Bruna S.', 'Ambiente lindo, café quentinho e a cutilagem mais delicada que já fiz.'], ['Mariana T.', 'Agendo pelo app em segundos e ainda recebo lembrete. Amo!']] },
    fid: { ativo: true, meta: 10, premio: '1 manicure grátis' }
  },
  barbearia: {
    nome: 'Navalha & Co.', slogan: 'Barbearia clássica desde 2019', tipo: 'Barbearia', cidade: 'Goiânia · GO', endereco: 'Rua 24, 310 - Centro - Goiânia - GO',
    horario: (() => { const h = H([2, 3, 4, 5], 540, 1200); h[6] = [[480, 1080]]; return h; })(), passo: 30,
    pros: [['Bruno Navalha', 'Barbeiro master', 'Degradê, navalhado e barba na toalha quente.'], ['Diego Santos', 'Barbeiro', 'Cortes clássicos e tesoura.'], ['Caio Lima', 'Barbeiro', 'Freestyle, pigmentação e platinado.']],
    servicos: [['Corte', 40, 45, 'scissors', ''], ['Barba completa', 30, 35, 'razor', ''], ['Corte + barba', 70, 70, 'combo', 'O clássico'], ['Pigmentação', 30, 30, 'brush', ''], ['Sobrancelha na navalha', 15, 15, 'razor', ''], ['Platinado', 120, 150, 'sparkle', '']],
    perfil: { sobre: 'Cadeira de couro, toalha quente e conversa boa. O ritual da barbearia clássica com técnica atual.', depoimentos: [['Felipe R.', 'Melhor degradê da cidade. Pontualidade de relógio suíço.'], ['André L.', 'Ambiente top e o agendamento pelo app é muito rápido.']] },
    fid: { ativo: true, meta: 10, premio: '1 corte grátis' }
  },
  pet: {
    nome: 'Patas & Bolhas', slogan: 'Banho, tosa e muito carinho', tipo: 'Pet shop', cidade: 'Goiânia · GO', endereco: 'Av. Anhanguera, 8800 - Setor Campinas - Goiânia - GO',
    horario: (() => { const h = H([1, 2, 3, 4, 5], 480, 1080); h[6] = [[480, 840]]; return h; })(), passo: 30,
    pros: [['Fernanda Alves', 'Groomer', 'Tosas na tesoura e raças de pelo longo.'], ['Lucas Prado', 'Banhista', 'Banhos terapêuticos e hidratação.']],
    servicos: [['Banho · porte pequeno', 45, 45, 'bath', ''], ['Banho · porte médio', 60, 60, 'bath', ''], ['Banho · porte grande', 75, 85, 'bath', ''], ['Banho + tosa higiênica', 75, 75, 'scissors', 'Mais pedido'], ['Tosa completa', 90, 100, 'scissors', ''], ['Hidratação de pelagem', 30, 40, 'drop', ''], ['Corte de unhas', 15, 20, 'paw', '']],
    perfil: { sobre: 'Produtos hipoalergênicos, secagem sem estresse e muito amor. Seu pet sai cheiroso, lindo e feliz.', depoimentos: [['Carla & Mel', 'A Mel ama ir lá! Volta cheirosa por dias e super tranquila.'], ['Rodrigo & Thor', 'Tosa perfeita e mandam foto quando ele fica pronto.']] },
    fid: { ativo: true, meta: 10, premio: '1 banho grátis' }
  },
  psicologo: {
    nome: 'Helena Prado', slogan: 'Psicóloga clínica · Terapia Cognitivo-Comportamental', tipo: 'Psicologia', cidade: 'Goiânia · GO', endereco: 'Rua T-37, 3500, sala 802 - Setor Bueno - Goiânia - GO',
    horario: H([1, 2, 3, 4, 5], 480, 1200), passo: 60,
    pros: [['Helena Prado', 'Psicóloga · CRP 09/12345', 'Atendo adolescentes e adultos em ansiedade, autoestima e relacionamentos.']],
    servicos: [['Primeira conversa', 50, 0, 'chat', 'Sem custo'], ['Psicoterapia individual', 50, 160, 'heart', ''], ['Sessão online', 50, 160, 'video', ''], ['Terapia de casal', 80, 260, 'people', ''], ['Orientação para pais', 50, 180, 'leaf', '']],
    perfil: { sobre: 'Sem julgamentos e no seu tempo: aqui você pode se entender melhor e construir mudanças possíveis.', registro: 'CRP 09/12345', abordagens: ['Ansiedade', 'Autoestima', 'Relacionamentos', 'Luto', 'Estresse no trabalho', 'Adolescentes'] },
    fid: { ativo: false, meta: 10, premio: '' }
  },
  tatuador: {
    nome: 'Black Lotus', slogan: 'Tattoo studio · Blackwork & Fine line', tipo: 'Estúdio de tatuagem', cidade: 'Goiânia · GO', endereco: 'Rua 3, 1022 - Setor Oeste - Goiânia - GO',
    horario: H([2, 3, 4, 5, 6], 600, 1140), passo: 60,
    pros: [['Rafa Ink', 'Blackwork & geométrico', '10 anos de estrada. Projetos autorais em preto sólido.'], ['Mari Lins', 'Fine line & floral', 'Traço fino, delicado e cheio de detalhe.']],
    servicos: [['Orçamento / conversa', 30, 0, 'chat', 'Sem custo'], ['Tattoo pequena · até 7 cm', 60, 200, 'needle', ''], ['Tattoo média · até 15 cm', 120, 450, 'needle', 'Mais pedida'], ['Sessão longa · fechamento', 240, 800, 'flame', ''], ['Fine line delicada', 90, 300, 'brush', ''], ['Retoque', 30, 0, 'star', 'Grátis em 60 dias']],
    perfil: { sobre: 'Arte autoral, biossegurança total e material descartável. Cada projeto é desenhado exclusivamente para você.', depoimentos: [['Gabi T.', 'Fiz meu fechamento com o Rafa, ficou insano. Cicatrizou perfeito.'], ['Leo M.', 'A Mari tem a mão mais leve que já vi. Ambiente muito limpo.']] },
    fid: { ativo: false, meta: 10, premio: '' }
  }
};
async function seedDemos(env) {
  const tem = await all(env, `SELECT slug FROM negocios WHERE slug LIKE 'demo-%'`);
  const ja = new Set(tem.map(x => x.slug));
  for (const seg of Object.keys(DEMOS)) {
    const slug = 'demo-' + seg; if (ja.has(slug)) continue;
    const d = DEMOS[seg];
    const extras = { ...JSON.parse(JSON.stringify(EXTRAS_PADRAO)), tema: { seg, cor: 1 }, perfil: d.perfil, fidelidade: d.fid, espera: { ativo: true, avisarAuto: true }, ia: { ativo: true, nome: 'Assistente', instrucoes: 'Seja simpático, acolhedor e direto. Use no máximo 3 frases.', info: '' } };
    const r = await run(env, `INSERT INTO negocios(slug,nome,slogan,tipo,cidade,endereco,whatsapp,instagram,avaliar_google,capa,plano,passo,horario,extras) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      slug, d.nome, d.slogan, d.tipo, d.cidade, d.endereco, '5564984283032', 'https://instagram.com/', 'https://www.google.com/maps', '', 'premium', d.passo, JSON.stringify(d.horario), JSON.stringify(extras));
    const id = r.meta.last_row_id;
    await env.DB.batch([
      ...d.pros.map((p, i) => env.DB.prepare('INSERT INTO profissionais(negocio_id,nome,cargo,bio,foto,ordem) VALUES(?,?,?,?,?,?)').bind(id, p[0], p[1], p[2], p[3] || null, i)),
      ...d.servicos.map((s, i) => env.DB.prepare('INSERT INTO servicos(negocio_id,nome,minutos,preco_centavos,icone,tag,ordem) VALUES(?,?,?,?,?,?,?)').bind(id, s[0], s[1], s[2] * 100, s[3], s[4], i))
    ]);
  }
}
// plano de assinatura de exemplo nas demonstrações
const PLANO_DEMO = { barbearia: ['Clube do Corte', 'Corte'], tatuador: null, pet: ['Banho do Mês', 'Banho'], pet2: ['Banho do Mês', 'Banho'], estetica: ['Pele em Dia', 'Limpeza'], estetica2: ['Pele em Dia', 'Limpeza'], dentista: null, dentista2: null, dentista3: null, manicure: ['Mãos Sempre Lindas', 'Manicure'], psicologo: ['Terapia Mensal', 'Sessão'] };
async function seedPlanosDemo(env) {
  const negs = await all(env, `SELECT id, slug FROM negocios WHERE slug LIKE 'demo-%'`);
  for (const n of negs) {
    const cfg = PLANO_DEMO[n.slug.slice(5)]; if (!cfg) continue;
    if (await one(env, 'SELECT id FROM planos_ass WHERE negocio_id=?', n.id)) continue;
    const sv = await all(env, 'SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 AND preco_centavos>0 ORDER BY ordem, id', n.id);
    const s = sv.find(x => x.nome.toLowerCase().includes(cfg[1].toLowerCase())) || sv[0]; if (!s) continue;
    const preco = Math.round(s.preco_centavos * 4 * 0.85 / 1000) * 1000 - 10;
    await run(env, 'INSERT INTO planos_ass(negocio_id,nome,preco_c,descricao,usos_mes,servico_id) VALUES(?,?,?,?,?,?)', n.id, cfg[0], preco, `4× ${s.nome} por mês, sempre no mesmo dia e horário`, 4, s.id);
  }
}
// ocupação de exemplo nas demonstrações (não grava nada; muda a cada dia)
function ocupacaoDemo(neg, de, dias, pros) {
  const out = [], hor = JSON.parse(neg.horario || '{}'), passo = neg.passo || 30;
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  for (let i = 0; i < dias; i++) {
    const dia = addDias(de, i);
    for (const [a, z] of (hor[diaSemana(dia)] || [])) for (let m = a; m < z; m += passo)
      for (const p of pros) if (hash(neg.slug + dia + m + p) < 0.32) out.push({ dia, ini: m, min: passo, pro: p });
  }
  return out;
}

async function init(env) {
  if (globalThis.__cdInit) return;
  await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
  const v = await env.DB.prepare(`SELECT v FROM config WHERE k='schema'`).first();
  if (!v || +v.v < VERSAO_SCHEMA) {
    for (const m of MIGRACOES) { try { await env.DB.prepare(m).run(); } catch (e) { /* coluna já existe */ } }
    await env.DB.prepare(`INSERT INTO config(k,v) VALUES('schema',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(String(VERSAO_SCHEMA)).run();
  }
  const n = await env.DB.prepare('SELECT COUNT(*) c FROM negocios').first();
  if (!n.c) {
    const r = await env.DB.prepare(`INSERT INTO negocios(slug,nome,slogan,tipo,cidade,endereco,whatsapp,instagram,avaliar_google,capa,plano,horario) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind('abarbearia', 'A Barbearia', 'Corte · Barba · Estilo', 'Barbearia', 'Goiatuba · GO', 'Rua Tietê, 50 - Goiatuba - GO', '5564984283032', 'https://instagram.com/', 'https://www.google.com/maps/search/?api=1&query=A+Barbearia+Goiatuba', '/ab-capa.webp', 'start', JSON.stringify(HORARIO_PADRAO)).run();
    const id = r.meta.last_row_id;
    const sv = [['Cabelo', 35, 3500, 'tes', ''], ['Barba', 20, 1500, 'nav', ''], ['Cabelo + Barba', 60, 5000, 'combo', 'Mais pedido'], ['Corte padrão Colégio Militar', 30, 2000, 'tes', ''], ['Pezinho', 15, 1500, 'nav', '']];
    await env.DB.batch([
      env.DB.prepare('INSERT INTO profissionais(negocio_id,nome,foto) VALUES(?,?,?)').bind(id, 'Victor Alves', '/ab-capa.webp'),
      ...sv.map((s, i) => env.DB.prepare('INSERT INTO servicos(negocio_id,nome,minutos,preco_centavos,icone,tag,ordem) VALUES(?,?,?,?,?,?,?)').bind(id, s[0], s[1], s[2], s[3], s[4], i)),
      env.DB.prepare('INSERT INTO usuarios(negocio_id,nome,email,senha_salt,senha_hash) VALUES(?,?,?,?,?)').bind(id, 'Victor Alves', 'abarbearia@seuapp.net', 'c01773f81ff5735fb4a28666ae5c2b01', '57e72bcaf6964a493ecb26d0a0d25082967e11dc623346578221fb7a73421b48')
    ]);
  }
  await env.DB.prepare("INSERT OR IGNORE INTO usuarios(negocio_id,nome,email,senha_salt,senha_hash,papel) VALUES(0,'Clube Digital','agencia@seuapp.net','be90025536e123ff890564d2c2c2dade','1867306fb0bdabf0b7979f8730424c120df4e6fc0ca5e6d4d7d06f60c9ba68da','agencia')").run();
  const agv = await env.DB.prepare("SELECT v FROM config WHERE k='ag_cred'").first();
  if (!agv || agv.v !== '1867306fb0bd') {
    await env.DB.batch([
      env.DB.prepare("UPDATE usuarios SET senha_salt='be90025536e123ff890564d2c2c2dade', senha_hash='1867306fb0bdabf0b7979f8730424c120df4e6fc0ca5e6d4d7d06f60c9ba68da' WHERE email='agencia@seuapp.net' AND papel='agencia'"),
      env.DB.prepare("DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE email='agencia@seuapp.net')"),
      env.DB.prepare("INSERT INTO config(k,v) VALUES('ag_cred','1867306fb0bd') ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    ]);
  }
  // formas de pagamento padrão para quem ainda não tem
  const semFormas = await env.DB.prepare('SELECT id FROM negocios WHERE id NOT IN (SELECT DISTINCT negocio_id FROM formas_pag)').all();
  for (const ng of semFormas.results) {
    await env.DB.batch([['Dinheiro', 0], ['Pix', 0], ['Cartão de débito', 1.99], ['Cartão de crédito', 3.49]].map((f, i) =>
      env.DB.prepare('INSERT INTO formas_pag(negocio_id,nome,taxa,ordem) VALUES(?,?,?,?)').bind(ng.id, f[0], f[1], i)));
  }
  await seedDemos(env); try { await seedPlanosDemo(env); } catch (e) { }
  globalThis.__cdInit = true;
}

/* ================================================================== */
/* Utilidades                                                          */
/* ================================================================== */
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const erro = (m, s = 400) => json({ erro: m }, s);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const soDig = s => String(s || '').replace(/\D/g, '');
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const cent = v => Math.max(0, Math.round((parseFloat(String(v ?? 0).replace(',', '.')) || 0) * 100));
const reais = c => (c || 0) / 100;
const int = (v, a = -1e9, b = 1e9) => Math.max(a, Math.min(b, Math.round(+v || 0)));
async function pbkdf2(senha, saltHex) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: 100000 }, k, 256));
}
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
function igual(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const hTxt = m => { const h = Math.floor(m / 60), r = m % 60; return (h ? h + (h > 1 ? ' horas' : ' hora') : '') + (h && r ? ' e ' : '') + (r ? r + ' min' : ''); };
function agoraBR() { const d = new Date(Date.now() - 3 * 3600e3); return { dia: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), ano: d.getUTCFullYear() }; }
const diaValido = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
function diaSemana(dia) { const [y, m, d] = dia.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
function addDias(dia, n) { const [y, m, d] = dia.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function addMes(dia, n = 1) { const [y, m, d] = dia.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const ult = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, ult)); return t.toISOString().slice(0, 10); }
function getCookie(req, nome) { const c = req.headers.get('cookie') || ''; const m = c.match(new RegExp('(?:^|; )' + nome + '=([^;]+)')); return m ? m[1] : null; }
const DSEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const hmS = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const diaCurto = dia => { const [, m, d] = dia.split('-'); return DSEM[diaSemana(dia)] + ' ' + d + '/' + m; };
const periodo = url => { const de = url.searchParams.get('de'), ate = url.searchParams.get('ate') || de; return diaValido(de) && diaValido(ate) && de <= ate ? [de, ate] : null; };
const all = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;
const one = (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first();
const run = (env, sql, ...b) => env.DB.prepare(sql).bind(...b).run();
const corpo = async req => { try { return await req.json(); } catch { return {}; } };

const hostDe = (url, req) => { const h = (req.headers.get('x-cd-host') || '').toLowerCase(); return /^[a-z0-9-]+\.seuapp\.net$/.test(h) ? h : url.hostname.toLowerCase(); };
function slugDe(url, req) {
  const host = hostDe(url, req);
  if (host.endsWith('.' + ROOT)) { const s = host.slice(0, -(ROOT.length + 1)); if (s && !AGENCIA.includes(s)) return s; }
  const q = url.searchParams.get('n') || req.headers.get('x-negocio');
  return q && /^[a-z0-9-]+$/.test(q) ? q : null;
}
function extrasDe(n) {
  let e = {}; try { e = JSON.parse(n.extras || '{}') || {}; } catch { }
  const o = {}; for (const k of Object.keys(EXTRAS_PADRAO)) o[k] = { ...EXTRAS_PADRAO[k], ...(e[k] || {}) };
  o.tema = e.tema || null; o.perfil = e.perfil || {}; o.suspenso = !!e.suspenso;
  o.pagoAte = diaValido(e.pagoAte) ? e.pagoAte : ''; o.inicio = diaValido(e.inicio) ? e.inicio : ''; o.vencido = !!(o.pagoAte && o.pagoAte < agoraBR().dia);
  o.recursos = Array.isArray(e.recursos) ? e.recursos.filter(k => REC[k]) : []; o.semRecursos = Array.isArray(e.semRecursos) ? e.semRecursos.filter(k => REC[k]) : []; o.limitePros = +e.limitePros || 0; o.adicional = +e.adicional || 0; o.minAntec = 'minAntec' in e ? int(e.minAntec, 0, 2880) : 30;
  return o;
}
const visitasPlano = pl => Math.min(Math.max(pl.usos_mes || 4, 1), 8);
const idsPlano = pl => { const l = String(pl.servico_ids || '').split(',').map(Number).filter(Boolean); return l.length ? l : (pl.servico_id ? [pl.servico_id] : []); };
const DIAS_SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function negocioPublico(n) {
  const { id, slug, nome, slogan, tipo, cidade, endereco, whatsapp, instagram, avaliar_google, capa, logo, plano, passo, dias_antecedencia } = n;
  const ex = extrasDe(n);
  return {
    id, slug, nome, slogan, tipo, cidade, endereco, whatsapp, instagram, avaliarGoogle: avaliar_google, capa, logo, plano, nivel: PLANO_NIVEL[plano] || 1, passo, diasAntecedencia: dias_antecedencia, horario: JSON.parse(n.horario || '{}'),
    fidelidade: ex.fidelidade.ativo ? { meta: ex.fidelidade.meta, premio: ex.fidelidade.premio } : null,
    espera: !!ex.espera.ativo, ia: ex.ia.ativo ? { nome: ex.ia.nome } : null,
    tema: ex.tema || null, perfil: ex.perfil || {}, minAntec: ex.minAntec
  };
}
const svOut = s => ({ id: s.id, nome: s.nome, min: s.minutos, preco: s.preco_centavos / 100, ic: s.icone, tag: s.tag, ativo: !!s.ativo, ordem: s.ordem });
const proOut = p => ({ id: p.id, nome: p.nome, cargo: p.cargo, bio: p.bio, foto: p.foto, ativo: !!p.ativo, ordem: p.ordem, comissaoServ: p.comissao_serv, comissaoProd: p.comissao_prod });


/* bloqueios que se repetem toda semana (ex.: almoço). "pulos" = dias liberados pelo dono. */
async function blFixos(env, negId, de, ate) {
  let fx = []; try { fx = await all(env, 'SELECT * FROM bloq_fixos WHERE negocio_id=?', negId); } catch (e) { return []; }
  const out = [];
  if (!fx.length) return out;
  for (let d = de; d <= ate; d = addDias(d, 1)) {
    const wd = diaSemana(d);
    for (const f of fx) {
      if (f.desde && d < f.desde) continue;
      if (!String(f.dias).split(',').map(Number).includes(wd)) continue;
      if ((',' + (f.pulos || '') + ',').includes(',' + d + ',')) continue;
      out.push({ id: 'f' + f.id, fixo_id: f.id, fixo: 1, dia: d, inicio: f.inicio, fim: f.fim, ini: f.inicio, min: f.fim - f.inicio, motivo: f.motivo, profissional_id: f.profissional_id, pro: f.profissional_id });
    }
  }
  return out;
}
async function ocupados(env, negId, dia, proId, ignorar = 0) {
  const ag = await all(env, `SELECT inicio ini, minutos min, profissional_id pro FROM agendamentos WHERE negocio_id=? AND dia=? AND status!='cancelado' AND id!=?`, negId, dia, ignorar);
  const bl = [...await all(env, 'SELECT inicio ini, (fim-inicio) min, profissional_id pro FROM bloqueios WHERE negocio_id=? AND dia=?', negId, dia), ...await blFixos(env, negId, dia, dia)];
  return [...ag.filter(a => !proId || !a.pro || a.pro === proId), ...bl.filter(b => !b.pro || !proId || b.pro === proId)];
}
function cabeNoHorario(n, dia, ini, min) {
  const per = (JSON.parse(n.horario || '{}')[diaSemana(dia)]) || [];
  return per.some(([a, z]) => ini >= a && ini + min <= z);
}
const conflita = (lista, ini, min) => lista.some(o => ini < o.ini + o.min && o.ini < ini + min);
async function proLivre(env, neg, dia, ini, min, pedido) {
  const pros = await all(env, 'SELECT id FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id', neg.id);
  const cands = pedido ? pros.filter(p => p.id === pedido) : pros;
  for (const p of cands) if (!conflita(await ocupados(env, neg.id, dia, p.id), ini, min)) return p.id;
  return null;
}


/* ---- horário fixo das assinaturas: mantém as próximas semanas sempre agendadas ---- */
const SEMANAS_FIXO = 8;
async function gerarFixo(env, neg, a) {
  let fx; try { fx = JSON.parse(a.fixo || ''); } catch (e) { return { criados: 0, conflitos: [] }; }
  if (!fx || !(fx.wd >= 0 && fx.wd <= 6) || !Number.isInteger(fx.ini) || !['ativa', 'pendente'].includes(a.status)) return { criados: 0, conflitos: [] };
  const plano = await one(env, 'SELECT * FROM planos_ass WHERE id=? AND negocio_id=?', a.plano_id, neg.id); if (!plano) return { criados: 0, conflitos: [] };
  const ids = idsPlano(plano);
  const lista = ids.length ? await all(env, `SELECT * FROM servicos WHERE negocio_id=? AND id IN (${ids.map(() => '?').join(',')})`, neg.id, ...ids) : [];
  if (!lista.length) return { criados: 0, conflitos: [], erro: 'O plano não tem serviço marcado' };
  const nomes = lista.map(x => x.nome).join(' + '), sids = lista.map(x => x.id).join(','), min = lista.reduce((s, x) => s + x.minutos, 0);
  const cli = await one(env, 'SELECT nome FROM clientes WHERE id=?', a.cliente_id);
  const now = agoraBR(); let d = now.dia;
  while (diaSemana(d) !== fx.wd || (d === now.dia && fx.ini < now.min)) d = addDias(d, 1);
  const fim = addDias(now.dia, 7 * SEMANAS_FIXO), out = { criados: 0, conflitos: [] };
  for (; d <= fim; d = addDias(d, 7)) {
    if (d < (a.inicio || '')) continue;
    const ja = await one(env, `SELECT id FROM agendamentos WHERE negocio_id=? AND cliente_id=? AND dia=? AND status!='cancelado'`, neg.id, a.cliente_id, d);
    if (ja) continue;
    const pulo = await one(env, `SELECT id FROM agendamentos WHERE negocio_id=? AND cliente_id=? AND dia=? AND inicio=? AND status='cancelado' AND obs LIKE 'Horário fixo%'`, neg.id, a.cliente_id, d, fx.ini);
    if (pulo) continue; // o dono cancelou essa semana de propósito
    if (!cabeNoHorario(neg, d, fx.ini, min)) { out.conflitos.push({ dia: d, motivo: 'fechado' }); continue; }
    const pro = await proLivre(env, neg, d, fx.ini, min, +fx.pro || 0);
    if (!pro) { out.conflitos.push({ dia: d, motivo: 'ocupado' }); continue; }
    await run(env, `INSERT INTO agendamentos(negocio_id,cliente_id,profissional_id,dia,inicio,minutos,servicos,servico_ids,total_centavos,obs,origem,nome_cliente) VALUES(?,?,?,?,?,?,?,?,0,?,'assinatura',?)`, neg.id, a.cliente_id, pro, d, fx.ini, min, nomes, sids, `Horário fixo · ${plano.nome}`, cli ? cli.nome : '');
    out.criados++;
  }
  return out;
}
async function estenderFixos(env, neg) {
  const k = 'fixos:' + neg.id, hoje = agoraBR().dia;
  const c = await one(env, 'SELECT v FROM config WHERE k=?', k); if (c && c.v === hoje) return;
  await run(env, `INSERT INTO config(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, hoje);
  const as = await all(env, `SELECT * FROM assinaturas WHERE negocio_id=? AND fixo!='' AND fixo IS NOT NULL AND status IN ('ativa','pendente')`, neg.id);
  for (const a of as) { try { await gerarFixo(env, neg, a); } catch (e) { console.log('fixo', e && e.message); } }
}

/* ================================================================== */
/* Notificações (Web Push / VAPID). O service worker busca o texto.    */
/* ================================================================== */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = s => b64u(new TextEncoder().encode(s));
let _vapid = null;
async function vapid(env) {
  if (_vapid) return _vapid;
  let row = await one(env, `SELECT v FROM config WHERE k='vapid'`);
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    await run(env, `INSERT OR IGNORE INTO config(k,v) VALUES('vapid',?)`, JSON.stringify({ jwk, pub }));
    row = await one(env, `SELECT v FROM config WHERE k='vapid'`);
  }
  const { jwk, pub } = JSON.parse(row.v);
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  _vapid = { key, pub };
  return _vapid;
}
async function enviarPush(env, sub, titulo, corpoTxt, url) {
  try {
    await run(env, 'UPDATE push_subs SET titulo=?, corpo=?, url=? WHERE id=?', titulo, corpoTxt, url || '/', sub.id);
    const { key, pub } = await vapid(env);
    const head = b64uStr(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const body = b64uStr(JSON.stringify({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:app.publique@gmail.com' }));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head + '.' + body));
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`, TTL: '86400', Urgency: 'high', 'Content-Length': '0' } });
    if (r.status === 404 || r.status === 410) await run(env, 'DELETE FROM push_subs WHERE id=?', sub.id);
    return r.ok;
  } catch (e) { return false; }
}
async function avisarDonos(env, negId, titulo, corpoTxt) {
  const subs = await all(env, `SELECT * FROM push_subs WHERE negocio_id=? AND tipo='dono'`, negId);
  await Promise.all(subs.map(s => enviarPush(env, s, titulo, corpoTxt, '/admin')));
}
async function avisarCliente(env, negId, tel, titulo, corpoTxt, url = '/') {
  if (!tel) return 0;
  const subs = await all(env, `SELECT * FROM push_subs WHERE negocio_id=? AND tipo='cliente' AND telefone=?`, negId, tel);
  const r = await Promise.all(subs.map(s => enviarPush(env, s, titulo, corpoTxt, url)));
  return r.filter(Boolean).length;
}
async function salvarSub(env, negId, tipo, sub, extra = {}) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) return false;
  await run(env, `INSERT INTO push_subs(negocio_id,tipo,endpoint,p256dh,auth,telefone,usuario_id) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET negocio_id=excluded.negocio_id, tipo=excluded.tipo, telefone=CASE WHEN excluded.telefone!='' THEN excluded.telefone ELSE push_subs.telefone END, usuario_id=COALESCE(excluded.usuario_id, push_subs.usuario_id)`,
    negId, tipo, sub.endpoint, str(sub.keys?.p256dh, 200), str(sub.keys?.auth, 100), extra.tel || '', extra.uid || null);
  return true;
}
const preencher = (t, v) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
async function avisarEspera(env, neg, dia) {
  const ex = extrasDe(neg); if (!ex.espera.ativo) return;
  const fila = await all(env, `SELECT * FROM espera WHERE negocio_id=? AND dia=? AND status='aguardando' ORDER BY id`, neg.id, dia);
  if (!fila.length) return;
  await avisarDonos(env, neg.id, '⏳ Horário liberado', `Abriu um horário em ${diaCurto(dia)}. ${fila.length} ${fila.length > 1 ? 'pessoas' : 'pessoa'} na lista de espera.`);
  if (ex.espera.avisarAuto) for (const f of fila) {
    const n = await avisarCliente(env, neg.id, f.telefone, 'Abriu um horário! ⏳', `${neg.nome}: liberou horário em ${diaCurto(dia)}. Toque para agendar antes que alguém pegue.`);
    if (n) await run(env, `UPDATE espera SET status='avisado' WHERE id=?`, f.id);
  }
}

/* ================================================================== */
/* Lembretes automáticos (chamado pelo agendador a cada 15 min)        */
/* ================================================================== */
async function cron(env) {
  const now = agoraBR(), amanha = addDias(now.dia, 1), out = { lembretes: 0, avaliacoes: 0, aniversarios: 0 };
  const negs = await all(env, 'SELECT * FROM negocios');
  for (const neg of negs) {
    const ex = extrasDe(neg).auto;
    if (ex.lembrete) {
      const ags = await all(env, `SELECT a.*, c.telefone FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.negocio_id=? AND a.status='confirmado' AND a.lembrete_auto=0 AND a.dia IN (?,?)`, neg.id, now.dia, amanha);
      for (const a of ags) {
        const falta = (a.dia === now.dia ? 0 : 1440) + a.inicio - now.min;
        if (falta > 0 && falta <= (ex.lembreteMin || 60)) {
          await run(env, 'UPDATE agendamentos SET lembrete_auto=1 WHERE id=?', a.id);
          out.lembretes += await avisarCliente(env, neg.id, a.telefone, '⏰ Lembrete do seu horário', `${neg.nome}: ${a.dia === now.dia ? 'hoje' : 'amanhã'} às ${hmS(a.inicio)} · ${a.servicos}. Te esperamos!`);
        }
      }
    }
    if (ex.avaliacao && neg.avaliar_google) {
      const ags = await all(env, `SELECT a.*, c.telefone FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.negocio_id=? AND a.status='atendido' AND a.avaliacao_auto=0 AND a.dia=?`, neg.id, now.dia);
      for (const a of ags) if (now.min >= a.inicio + a.minutos + 60) {
        await run(env, 'UPDATE agendamentos SET avaliacao_auto=1 WHERE id=?', a.id);
        out.avaliacoes += await avisarCliente(env, neg.id, a.telefone, '⭐ Como foi seu atendimento?', `Obrigado pela visita na ${neg.nome}! Toque para deixar sua avaliação no Google.`, neg.avaliar_google);
      }
    }
    if (ex.aniversario && now.min >= 540) {
      const md = now.dia.slice(5);
      const cl = await all(env, `SELECT * FROM clientes WHERE negocio_id=? AND substr(nascimento,6)=?`, neg.id, md);
      for (const c of cl) {
        const r = await run(env, `INSERT OR IGNORE INTO envios(negocio_id,tipo,ref) VALUES(?,?,?)`, neg.id, 'aniv', now.ano + '-' + c.id);
        if (r.meta.changes) out.aniversarios += await avisarCliente(env, neg.id, c.telefone, '🎉 Feliz aniversário!', preencher(ex.aniversarioMsg, { nome: c.nome.split(' ')[0], negocio: neg.nome }));
      }
    }
  }
  return out;
}

/* ================================================================== */
/* Assistente com IA (Workers AI)                                      */
/* ================================================================== */
const _iaUso = new Map();
async function respostaIA(env, neg, msgs) {
  if (!env.AI) return 'O assistente ainda está sendo ligado. Por enquanto, toque em "Agendar horário" ou chame no WhatsApp. 🙂';
  const ex = extrasDe(neg).ia;
  const sv = await all(env, 'SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id', neg.id);
  const pros = await all(env, 'SELECT nome, cargo FROM profissionais WHERE negocio_id=? AND ativo=1', neg.id);
  const hor = JSON.parse(neg.horario || '{}'), DN = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const horTxt = [1, 2, 3, 4, 5, 6, 0].map(d => DN[d] + ': ' + ((hor[d] || []).length ? hor[d].map(([a, z]) => hmS(a) + ' às ' + hmS(z)).join(' e ') : 'fechado')).join('; ');
  const sistema = `Você é ${ex.nome}, atendente virtual da ${neg.nome} (${neg.tipo || 'negócio'}) em ${neg.cidade}. Responda sempre em português do Brasil.
${ex.instrucoes}
Dados oficiais (use só estes, nunca invente preços, horários ou serviços):
- Endereço: ${neg.endereco}
- Horário: ${horTxt}
- Serviços: ${sv.map(s => `${s.nome} R$ ${(s.preco_centavos / 100).toFixed(2).replace('.', ',')} (${s.minutos} min)`).join('; ')}
- Profissionais: ${pros.map(p => p.nome + (p.cargo ? ' (' + p.cargo + ')' : '')).join(', ')}
- WhatsApp: ${neg.whatsapp}
${ex.info ? 'Informações extras do dono: ' + ex.info : ''}
REGRA MAIS IMPORTANTE: você NÃO consegue agendar, anotar, reservar, confirmar, remarcar nem cancelar horários. Nunca diga "anotei", "agendei", "marquei", "reservei" ou "está confirmado". Para agendar, diga sempre que a própria pessoa deve tocar no botão "Agendar horário" no app e escolher o horário livre — só vale o que aparecer lá. Nunca diga que um horário está livre ou ocupado. Use somente o horário de funcionamento acima.
Se não souber algo, sugira chamar no WhatsApp. Nunca peça dados de pagamento.`;
  const hist = (Array.isArray(msgs) ? msgs : []).slice(-8).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: str(m.content, 600) })).filter(m => m.content);
  for (const modelo of IA_MODELOS) {
    try {
      const r = await env.AI.run(modelo, { messages: [{ role: 'system', content: sistema }, ...hist], max_tokens: 400, temperature: 0.4 });
      let txt = typeof r === 'string' ? r : (r && (r.response || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content) || r.output_text || r.result && r.result.response)) || '';
      if (typeof txt !== 'string') txt = JSON.stringify(txt);
      txt = txt.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      if (txt && /\b(anotei|agendei|marquei|reservei|reservado|agendado para você|está confirmad[oa]|confirmei|ficou marcado)\b/i.test(txt)) txt = 'Eu não consigo marcar horários por aqui. 🙂 Para agendar, toque em "Agendar horário" aqui no app e escolha um horário livre — só vale o que você confirmar lá. Posso te ajudar com preços, serviços ou horário de funcionamento?';
      if (txt) return str(txt, 1500);
    } catch (e) { console.log('ia', modelo, e && e.message); }
  }
  return 'Estou com instabilidade agora. Toque em "Agendar horário" ou chame no WhatsApp. 🙂';
}

/* ================================================================== */
/* Sessão                                                              */
/* ================================================================== */
const NEG_CACHE = new Map(), SESS_CACHE = new Map();
async function sessao(env, req) {
  const tok = getCookie(req, 'cd_sess'); if (!tok) return null;
  const h = await sha256(tok), c = SESS_CACHE.get(h);
  if (c && Date.now() - c.t < 60000) return c.r && c.r.expira > Date.now() ? c.r : null;
  const r = await one(env, `SELECT u.id uid, u.nome, u.email, u.papel, u.negocio_id, s.expira FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=?`, h);
  if (SESS_CACHE.size > 500) SESS_CACHE.clear();
  SESS_CACHE.set(h, { t: Date.now(), r });
  return r && r.expira > Date.now() ? r : null;
}
const cookieSess = (tok, maxAge) => `cd_sess=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/* ================================================================== */
/* Cadastros simples (produtos, formas de pagamento, despesas, planos) */
/* ================================================================== */
const CRUD = {
  produtos: { rec: ['produtos', 'caixa', 'estoque'], t: 'produtos', f: { nome: ['s', 80, 1], preco: ['m', 'preco_c'], custo: ['m', 'custo_c'], estoque: ['i'], estoque_min: ['i'], ativo: ['b'] }, ord: 'ativo DESC, nome', soft: 1, nivel: 2 },
  pagamentos: { rec: ['pagamentos', 'caixa'], t: 'formas_pag', f: { nome: ['s', 40, 1], taxa: ['n'], ativo: ['b'], ordem: ['i'] }, ord: 'ativo DESC, ordem, id', soft: 1, nivel: 2 },
  despesas: { rec: ['contas'], t: 'despesas', f: { descricao: ['s', 120, 1], categoria: ['s', 40], valor: ['m', 'valor_c'], vencimento: ['d'], pago: ['b'], pago_em: ['d'], recorrente: ['b'], obs: ['s', 300] }, ord: 'vencimento, id', range: 'vencimento', nivel: 2 },
  planos: { rec: ['assinaturas'], t: 'planos_ass', f: { nome: ['s', 80, 1], preco: ['m', 'preco_c'], descricao: ['s', 300], usos_mes: ['i'], servico_id: ['i'], servico_ids: ['s', 200], ativo: ['b'] }, ord: 'ativo DESC, id', soft: 1, nivel: 2 }
};
function crudIn(spec, b, parcial) {
  const cols = [], vals = [];
  for (const [k, [tp, a, req]] of Object.entries(spec.f)) {
    if (!(k in b)) { if (!parcial && tp === 's' && req) return { erro: 'Preencha o campo ' + k }; continue; }
    let v = b[k], col = k;
    if (tp === 's') { v = str(v, a); if (req && v.length < 2) return { erro: 'Nome muito curto' }; }
    else if (tp === 'm') { col = a; v = cent(v); }
    else if (tp === 'n') v = Math.max(0, Math.min(100, parseFloat(String(v).replace(',', '.')) || 0));
    else if (tp === 'i') v = int(v, -1e6, 1e6);
    else if (tp === 'b') v = v ? 1 : 0;
    else if (tp === 'd') { v = diaValido(v) ? v : ''; if (k === 'vencimento' && !v) return { erro: 'Data inválida' }; }
    cols.push(col); vals.push(v);
  }
  return { cols, vals };
}
function crudOut(spec, r) {
  const o = { id: r.id };
  for (const [k, [tp, a]] of Object.entries(spec.f)) o[k] = tp === 'm' ? reais(r[a]) : tp === 'b' ? !!r[k] : r[k];
  return o;
}

/* ================================================================== */
/* Relatório                                                           */
/* ================================================================== */
async function relatorio(env, negId, de, ate) {
  const vendas = await all(env, `SELECT * FROM vendas WHERE negocio_id=? AND status='ok' AND dia BETWEEN ? AND ?`, negId, de, ate);
  const itens = await all(env, `SELECT i.* FROM venda_itens i JOIN vendas v ON v.id=i.venda_id WHERE v.negocio_id=? AND v.status='ok' AND v.dia BETWEEN ? AND ?`, negId, de, ate);
  const assP = await all(env, `SELECT * FROM ass_pagamentos WHERE negocio_id=? AND dia BETWEEN ? AND ?`, negId, de, ate);
  const desp = await all(env, `SELECT * FROM despesas WHERE negocio_id=? AND vencimento BETWEEN ? AND ?`, negId, de, ate);
  const despPagas = await all(env, `SELECT * FROM despesas WHERE negocio_id=? AND pago=1 AND pago_em BETWEEN ? AND ?`, negId, de, ate);
  const lanc = await all(env, `SELECT * FROM comissao_lanc WHERE negocio_id=? AND dia BETWEEN ? AND ?`, negId, de, ate);
  const compras = await all(env, `SELECT * FROM estoque_mov WHERE negocio_id=? AND tipo='entrada' AND dia BETWEEN ? AND ?`, negId, de, ate);
  const pros = await all(env, 'SELECT * FROM profissionais WHERE negocio_id=?', negId);
  const formas = await all(env, 'SELECT * FROM formas_pag WHERE negocio_id=?', negId);
  const ags = await all(env, `SELECT status, COUNT(*) n, SUM(total_centavos) t FROM agendamentos WHERE negocio_id=? AND dia BETWEEN ? AND ? GROUP BY status`, negId, de, ate);

  const S = a => a.reduce((s, x) => s + x, 0);
  // desconto rateado proporcionalmente aos itens
  const fator = {}; vendas.forEach(v => fator[v.id] = v.subtotal_c ? v.total_c / v.subtotal_c : 1);
  const liq = i => i.preco_c * i.qtd * (fator[i.venda_id] ?? 1);
  const recServ = S(itens.filter(i => i.tipo === 'servico').map(liq)), recProd = S(itens.filter(i => i.tipo === 'produto').map(liq)), recAss = S(assP.map(p => p.valor_c));
  const bruto = recServ + recProd + recAss;
  const taxas = S(vendas.map(v => v.taxa_c)) + S(assP.map(p => p.taxa_c || 0));
  const cmv = S(itens.filter(i => i.tipo === 'produto').map(i => i.custo_c * i.qtd));
  const porPro = {};
  for (const p of pros) porPro[p.id] = { id: p.id, nome: p.nome, atend: 0, servicos: 0, produtos: 0, comissao: 0, bonus: 0, vales: 0, pagos: 0 };
  const atendPorPro = {}; vendas.forEach(v => { if (v.profissional_id && porPro[v.profissional_id]) atendPorPro[v.profissional_id] = (atendPorPro[v.profissional_id] || 0) + 1; });
  for (const i of itens) {
    const p = porPro[i.profissional_id]; if (!p) continue;
    const pr = pros.find(x => x.id === i.profissional_id), v = liq(i);
    if (i.tipo === 'servico') { p.servicos += v; p.comissao += v * (pr.comissao_serv || 0) / 100; } else { p.produtos += v; p.comissao += v * (pr.comissao_prod || 0) / 100; }
  }
  for (const l of lanc) { const p = porPro[l.profissional_id]; if (!p) continue; if (l.tipo === 'bonus') p.bonus += l.valor_c; else if (l.tipo === 'vale') p.vales += l.valor_c; else if (l.tipo === 'pagamento') p.pagos += l.valor_c; }
  const proList = Object.values(porPro).map(p => ({ ...p, atend: atendPorPro[p.id] || 0, saldo: Math.round(p.comissao + p.bonus - p.vales - p.pagos) }));
  const comissoes = S(proList.map(p => p.comissao + p.bonus));
  const despesas = S(desp.map(d => d.valor_c));
  const porForma = formas.map(f => ({ nome: f.nome, total: reais(S(vendas.filter(v => v.forma_id === f.id).map(v => v.total_c)) + S(assP.filter(a => a.forma_id === f.id).map(a => a.valor_c))), taxa: reais(S(vendas.filter(v => v.forma_id === f.id).map(v => v.taxa_c))) })).filter(f => f.total);
  const top = (tipo) => { const m = {}; itens.filter(i => i.tipo === tipo).forEach(i => { m[i.nome] = m[i.nome] || { nome: i.nome, qtd: 0, total: 0 }; m[i.nome].qtd += i.qtd; m[i.nome].total += liq(i); }); return Object.values(m).sort((a, b) => b.total - a.total).slice(0, 10).map(x => ({ ...x, total: reais(x.total) })); };
  const porCat = {}; desp.forEach(d => porCat[d.categoria] = (porCat[d.categoria] || 0) + d.valor_c);
  const sem = [0, 0, 0, 0, 0, 0, 0]; vendas.forEach(v => sem[diaSemana(v.dia)] += v.total_c);
  const entradas = S(vendas.map(v => v.total_c - v.taxa_c)) + S(assP.map(p => p.valor_c - (p.taxa_c || 0)));
  const saidas = S(despPagas.map(d => d.valor_c)) + S(lanc.filter(l => l.tipo !== 'bonus').map(l => l.valor_c)) + S(compras.map(c => c.custo_c * c.qtd));
  const agSt = {}; ags.forEach(a => agSt[a.status] = { n: a.n, total: reais(a.t) });
  return {
    de, ate, atendimentos: vendas.length, ticket: vendas.length ? reais(S(vendas.map(v => v.total_c)) / vendas.length) : 0, descontos: reais(S(vendas.map(v => v.desconto_c))),
    dre: { servicos: reais(recServ), produtos: reais(recProd), assinaturas: reais(recAss), bruto: reais(bruto), taxas: reais(taxas), liquido: reais(bruto - taxas), cmv: reais(cmv), lucroBruto: reais(bruto - taxas - cmv), comissoes: reais(comissoes), despesas: reais(despesas), lucro: reais(bruto - taxas - cmv - comissoes - despesas) },
    fluxo: { entradas: reais(entradas), saidas: reais(saidas), despesasPagas: reais(S(despPagas.map(d => d.valor_c))), comissoesPagas: reais(S(lanc.filter(l => l.tipo !== 'bonus').map(l => l.valor_c))), compras: reais(S(compras.map(c => c.custo_c * c.qtd))), saldo: reais(entradas - saidas) },
    profissionais: proList.map(p => ({ ...p, servicos: reais(p.servicos), produtos: reais(p.produtos), comissao: reais(p.comissao), bonus: reais(p.bonus), vales: reais(p.vales), pagos: reais(p.pagos), saldo: reais(p.saldo) })),
    formas: porForma, topServicos: top('servico'), topProdutos: top('produto'), despesasPorCategoria: Object.entries(porCat).map(([k, v]) => ({ nome: k, total: reais(v) })), semana: sem.map(reais), agenda: agSt
  };
}

/* ================================================================== */
/* API                                                                 */
/* ================================================================== */

/* ================================================================== */
/* Painel da agência (Clube Digital)                                   */
/* ================================================================== */
const PLANO_PRECO = { start: 4990, essencial: 6990, profissional: 9990, premium: 11990 };
const cookieAg = (tok, maxAge) => `cd_ag=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
function senhaTemp() { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint8Array(10)); return Array.from(r, x => a[x % a.length]).join(''); }
const slugOk = x => /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(x || '');
const RESERVADOS = ['a', 'admin', 'api', 'app', 'agencia', 'demo', 'www', 'f', 'img', 'min', 'sw', 'index', 'clubedigital', 'agenciapublique'];
async function apiAgencia(req, env, url) {
  const p = url.pathname, m = req.method;
  if (m !== 'GET' && req.headers.get('x-cd') !== '1') return erro('Requisição inválida', 403);
  if (p === '/api/agencia/login' && m === 'POST') {
    const b = await corpo(req);
    const u = await one(env, "SELECT * FROM usuarios WHERE email=? AND papel='agencia'", str(b.email, 120).toLowerCase());
    if (!u || !igual(await pbkdf2(String(b.senha || ''), u.senha_salt), u.senha_hash)) return erro('E-mail ou senha incorretos', 401);
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([env.DB.prepare('DELETE FROM sessoes WHERE expira<?').bind(Date.now()), env.DB.prepare('INSERT INTO sessoes(token_hash,usuario_id,expira) VALUES(?,?,?)').bind(await sha256(tok), u.id, Date.now() + SESS_DAYS * 864e5)]);
    return json({ ok: true }, 200, { 'set-cookie': cookieAg(tok, SESS_DAYS * 86400) });
  }
  const tok = getCookie(req, 'cd_ag');
  const s = tok ? await one(env, `SELECT u.id uid, u.nome, u.email, u.papel, u.senha_salt, u.senha_hash, s.expira FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=?`, await sha256(tok)) : null;
  if (!s || s.expira < Date.now() || s.papel !== 'agencia') return erro('Faça login', 401);
  if (p === '/api/agencia/logout' && m === 'POST') { await run(env, 'DELETE FROM sessoes WHERE token_hash=?', await sha256(tok)); return json({ ok: true }, 200, { 'set-cookie': cookieAg('x', 0) }); }
  if (p === '/api/agencia/senha' && m === 'POST') {
    const b = await corpo(req);
    if (!igual(await pbkdf2(String(b.atual || ''), s.senha_salt), s.senha_hash)) return erro('Senha atual incorreta', 401);
    if (String(b.nova || '').length < 8) return erro('A nova senha precisa ter pelo menos 8 caracteres');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await run(env, 'UPDATE usuarios SET senha_salt=?, senha_hash=? WHERE id=?', salt, await pbkdf2(String(b.nova), salt), s.uid);
    return json({ ok: true });
  }
  const hoje = agoraBR().dia, d30 = addDias(hoje, -30), mes = hoje.slice(0, 8) + '01';
  const saida = async n => {
    const ex = extrasDe(n);
    const st = await one(env, `SELECT (SELECT COUNT(*) FROM agendamentos WHERE negocio_id=?1 AND status!='cancelado') ag_total, (SELECT COUNT(*) FROM agendamentos WHERE negocio_id=?1 AND status!='cancelado' AND dia>=?2 AND dia<=?3) ag_30, (SELECT COUNT(*) FROM agendamentos WHERE negocio_id=?1 AND status!='cancelado' AND dia>?3) ag_futuros, (SELECT MAX(dia) FROM agendamentos WHERE negocio_id=?1) ultimo, (SELECT COUNT(*) FROM clientes WHERE negocio_id=?1) clientes, (SELECT COUNT(*) FROM profissionais WHERE negocio_id=?1 AND ativo=1) pros, (SELECT email FROM usuarios WHERE negocio_id=?1 AND papel='dono' ORDER BY id LIMIT 1) email`, n.id, d30, hoje);
    return { id: n.id, slug: n.slug, nome: n.nome, tipo: n.tipo, cidade: n.cidade, whatsapp: n.whatsapp, plano: n.plano, preco: (PLANO_PRECO[n.plano] || 0) + ex.adicional, adicional: ex.adicional, recursos: ex.recursos, semRecursos: ex.semRecursos, limitePros: ex.limitePros, criado_em: n.criado_em, tema: ex.tema || null, suspenso: !!ex.suspenso, pagoAte: ex.pagoAte, vencido: ex.vencido, inicio: ex.inicio || String(n.criado_em || '').slice(0, 10), propria: n.slug === 'abarbearia', ...st };
  };
  if (p === '/api/agencia/negocios' && m === 'GET') {
    const ns = await all(env, "SELECT * FROM negocios WHERE slug NOT LIKE 'demo-%' ORDER BY id DESC");
    const lista = []; for (const n of ns) lista.push(await saida(n));
    const ativos = lista.filter(x => !x.suspenso && !x.vencido);
    return json({ usuario: { nome: s.nome, email: s.email }, negocios: lista, resumo: { clientes: ativos.length, mrr: ativos.reduce((a, x) => a + x.preco, 0), ag30: lista.reduce((a, x) => a + x.ag_30, 0), novos: lista.filter(x => (x.criado_em || '') >= mes).length } });
  }
  if (p === '/api/agencia/negocios' && m === 'POST') {
    const b = await corpo(req);
    const nome = str(b.nome, 80), slug = str(b.slug, 40).toLowerCase(), seg = str(b.seg, 20), cor = int(b.cor || 1, 1, 8), plano = PLANO_NIVEL[b.plano] ? b.plano : 'profissional';
    const email = str(b.email, 120).toLowerCase(), dono = str(b.dono, 80) || nome;
    if (!nome) return erro('Informe o nome do negócio');
    if (!slugOk(slug) || RESERVADOS.includes(slug)) return erro('Endereço inválido: use letras minúsculas, números e hífen (3 a 40)');
    if (!temaOk(seg)) return erro('Escolha um modelo');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return erro('Informe um e-mail válido para o login do cliente');
    if (await one(env, 'SELECT id FROM negocios WHERE slug=?', slug)) return erro('Esse endereço já está em uso');
    if (await one(env, 'SELECT id FROM usuarios WHERE email=?', email)) return erro('Esse e-mail já tem login em outro negócio');
    const base = DEMOS[seg] || DEMOS[LAYOUTS[seg]] || DEMOS.estetica;
    const extras = { ...JSON.parse(JSON.stringify(EXTRAS_PADRAO)), tema: { seg, cor }, perfil: { sobre: str(b.sobre, 600) }, fidelidade: { ...base.fid } };
    const wa = String(b.whatsapp || '').replace(/\D/g, '');
    const r = await run(env, `INSERT INTO negocios(slug,nome,slogan,tipo,cidade,endereco,whatsapp,instagram,plano,passo,horario,extras) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      slug, nome, str(b.slogan, 120) || base.slogan, str(b.tipo, 60) || base.tipo, str(b.cidade, 60), str(b.endereco, 160), wa ? (wa.length <= 11 ? '55' + wa : wa) : '', str(b.instagram, 160), plano, base.passo || 30, JSON.stringify(base.horario || HORARIO_PADRAO), JSON.stringify(extras));
    const id = r.meta.last_row_id, senha = senhaTemp(), salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO profissionais(negocio_id,nome,cargo,ordem) VALUES(?,?,?,0)').bind(id, dono, str(b.cargo, 60)),
      ...(b.servicosModelo === false ? [] : base.servicos.map((x, i) => env.DB.prepare('INSERT INTO servicos(negocio_id,nome,minutos,preco_centavos,icone,tag,ordem) VALUES(?,?,?,?,?,?,?)').bind(id, x[0], x[1], x[2] * 100, x[3], x[4], i))),
      env.DB.prepare("INSERT INTO usuarios(negocio_id,nome,email,senha_salt,senha_hash,papel) VALUES(?,?,?,?,?,'dono')").bind(id, dono, email, salt, await pbkdf2(senha, salt)),
      ...[['Dinheiro', 0], ['Pix', 0], ['Cartão de débito', 1.99], ['Cartão de crédito', 3.49]].map((f, i) => env.DB.prepare('INSERT INTO formas_pag(negocio_id,nome,taxa,ordem) VALUES(?,?,?,?)').bind(id, f[0], f[1], i))
    ]);
    const n = await one(env, 'SELECT * FROM negocios WHERE id=?', id);
    return json({ ok: true, negocio: await saida(n), acesso: { email, senha } });
  }
  let mm = p.match(/^\/api\/agencia\/negocios\/(\d+)(\/senha)?$/);
  if (mm) {
    const n = await one(env, "SELECT * FROM negocios WHERE id=? AND slug NOT LIKE 'demo-%'", +mm[1]);
    if (!n) return erro('Cliente não encontrado', 404);
    if (mm[2] && m === 'POST') {
      const u = await one(env, "SELECT id, email FROM usuarios WHERE negocio_id=? AND papel='dono' ORDER BY id LIMIT 1", n.id);
      if (!u) return erro('Esse cliente não tem login de dono');
      const senha = senhaTemp(), salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      await env.DB.batch([env.DB.prepare('UPDATE usuarios SET senha_salt=?, senha_hash=? WHERE id=?').bind(salt, await pbkdf2(senha, salt), u.id), env.DB.prepare('DELETE FROM sessoes WHERE usuario_id=?').bind(u.id)]);
      return json({ ok: true, acesso: { email: u.email, senha } });
    }
    if (!mm[2] && m === 'PUT') {
      const b = await corpo(req), ex = extrasDe(n);
      if (b.seg !== undefined || b.cor !== undefined) { const seg = b.seg !== undefined ? str(b.seg, 20) : (ex.tema && ex.tema.seg); if (!temaOk(seg)) return erro('Modelo inválido'); ex.tema = { seg, cor: int(b.cor !== undefined ? b.cor : (ex.tema && ex.tema.cor) || 1, 1, 8) }; }
      if (b.suspenso !== undefined) ex.suspenso = !!b.suspenso;
      if (b.pagoAte !== undefined) ex.pagoAte = diaValido(b.pagoAte) ? b.pagoAte : '';
      if (b.inicio !== undefined) ex.inicio = diaValido(b.inicio) ? b.inicio : '';
      if (Array.isArray(b.recursos)) ex.recursos = [...new Set(b.recursos.filter(k => REC[k]))];
      if (Array.isArray(b.semRecursos)) ex.semRecursos = [...new Set(b.semRecursos.filter(k => REC[k]))];
      if (b.limitePros !== undefined) ex.limitePros = int(b.limitePros || 0, 0, 999);
      if (b.adicional !== undefined) ex.adicional = cent(b.adicional || 0);
      const plano = b.plano !== undefined ? (PLANO_NIVEL[b.plano] ? b.plano : n.plano) : n.plano;
      const nome = b.nome !== undefined ? (str(b.nome, 80) || n.nome) : n.nome;
      const wa = b.whatsapp !== undefined ? String(b.whatsapp).replace(/\D/g, '') : n.whatsapp;
      await run(env, 'UPDATE negocios SET nome=?, plano=?, whatsapp=?, cidade=?, extras=? WHERE id=?', nome, plano, wa && wa.length <= 11 ? '55' + wa : wa, b.cidade !== undefined ? str(b.cidade, 60) : n.cidade, JSON.stringify(ex), n.id);
      return json({ ok: true, negocio: await saida(await one(env, 'SELECT * FROM negocios WHERE id=?', n.id)) });
    }
  }
  return erro('Rota não encontrada', 404);
}
async function api(req, env, url, ctx) {
  await init(env);
  const p = url.pathname, m = req.method;

  if (p === '/api/cron') return json(await cron(env));
  let f = p.match(/^\/f\/(\d+)$/);
  if (f && m === 'GET') {
    const a = await one(env, 'SELECT mime, dados FROM arquivos WHERE id=?', +f[1]);
    if (!a) return new Response('não encontrado', { status: 404 });
    return new Response(new Uint8Array(a.dados), { headers: { 'content-type': a.mime, 'cache-control': 'public, max-age=31536000, immutable' } });
  }

  if (p.startsWith('/api/agencia/')) return apiAgencia(req, env, url);
  const _slug = slugDe(url, req), _nc = NEG_CACHE.get(_slug);
  let neg = (m === 'GET' && _nc && Date.now() - _nc.t < 10000) ? _nc.n : null;
  if (!neg) { neg = await one(env, 'SELECT * FROM negocios WHERE slug=?', _slug); if (neg) NEG_CACHE.set(_slug, { t: Date.now(), n: neg }); }
  if (!neg) return erro('Negócio não encontrado', 404);
  if (m !== 'GET') NEG_CACHE.delete(_slug);
  const nivel = PLANO_NIVEL[neg.plano] || 1;

  /* ------------------------- público ------------------------- */
  if (p === '/manifest.webmanifest' || p === '/admin.webmanifest') {
    const adm = p.startsWith('/admin');
    const hs = hostDe(url, req), viaSub = hs.endsWith('.' + ROOT) && !AGENCIA.includes(hs.slice(0, -(ROOT.length + 1)));
    const B = viaSub ? '' : '/a/' + neg.slug;
    let ico = 'cd';
    try { const t = await env.ASSETS.fetch(new Request(new URL(`/${neg.slug}-m-512.png`, url))); if (t.ok && (t.headers.get('content-type') || '').includes('image/png')) ico = neg.slug; } catch (e) { }
    const icons = [192, 512].flatMap(z => [{ src: `/${ico}-${z}.png`, sizes: `${z}x${z}`, type: 'image/png', purpose: 'any' }, { src: `/${ico}-m-${z}.png`, sizes: `${z}x${z}`, type: 'image/png', purpose: 'maskable' }]);
    return new Response(JSON.stringify({ name: adm ? 'Painel ' + neg.nome : neg.nome, short_name: adm ? 'Painel' : neg.nome.slice(0, 12), start_url: B + (adm ? '/admin' : '/'), scope: B + (adm ? '/admin' : '/'), id: B + (adm ? '/admin' : '/'), display: 'standalone', background_color: '#0b0706', theme_color: '#0b0706', lang: 'pt-BR', icons }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } });
  }
  if (p === '/api/negocio' && m === 'GET') {
    const pros = await all(env, 'SELECT * FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id', neg.id);
    const sv = await all(env, 'SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id', neg.id);
    const lista = pros.slice(0, limPros(neg)).map(x => ({ id: x.id, nome: x.nome, cargo: x.cargo, bio: x.bio, foto: x.foto }));
    return json({ negocio: negocioPublico(neg), pro: lista[0] || null, pros: lista, servicos: sv.map(svOut) });
  }
  if (p === '/api/ocupados' && m === 'GET') {
    ctx.waitUntil(estenderFixos(env, neg).catch(() => { }));
    const de = url.searchParams.get('de'), dias = Math.min(+url.searchParams.get('dias') || 1, 200);
    if (!diaValido(de)) return erro('Data inválida');
    const ate = addDias(de, dias - 1);
    const ag = await all(env, `SELECT dia, inicio ini, minutos min, profissional_id pro FROM agendamentos WHERE negocio_id=? AND dia BETWEEN ? AND ? AND status!='cancelado'`, neg.id, de, ate);
    const bl = [...await all(env, 'SELECT dia, inicio ini, (fim-inicio) min, profissional_id pro FROM bloqueios WHERE negocio_id=? AND dia BETWEEN ? AND ?', neg.id, de, ate), ...(await blFixos(env, neg.id, de, ate)).map(x => ({ dia: x.dia, ini: x.ini, min: x.min, pro: x.pro }))];
    let fake = [];
    if (neg.slug.startsWith('demo-')) { const pr = (await all(env, 'SELECT id FROM profissionais WHERE negocio_id=? AND ativo=1', neg.id)).map(x => x.id); fake = ocupacaoDemo(neg, de, Math.min(dias, 90), pr); }
    return json({ ocupados: [...ag, ...bl, ...fake] });
  }
  if (p === '/api/agendar' && m === 'POST') {
    const b = await corpo(req);
    const dia = b.dia, ini = +b.ini, nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13), obs = str(b.obs, 300);
    if (!diaValido(dia) || !Number.isInteger(ini)) return erro('Data ou horário inválido');
    if (nome.length < 2 || tel.length < 10) return erro('Informe nome e WhatsApp com DDD');
    const ids = (Array.isArray(b.servicos) ? b.servicos : []).map(Number).filter(Boolean).slice(0, 10);
    if (!ids.length) return erro('Escolha pelo menos um serviço');
    const sv = await all(env, `SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 AND id IN (${ids.map(() => '?').join(',')})`, neg.id, ...ids);
    if (sv.length !== ids.length) return erro('Serviço indisponível');
    const min = sv.reduce((a, s) => a + s.minutos, 0), total = sv.reduce((a, s) => a + s.preco_centavos, 0);
    const now = agoraBR(), lim = addDias(now.dia, neg.dias_antecedencia || 60);
    if (dia < now.dia || dia > lim) return erro('Esse horário não está mais disponível');
    const antec = extrasDe(neg).minAntec, falta = Math.round((Date.parse(dia + 'T00:00:00Z') - Date.parse(now.dia + 'T00:00:00Z')) / 6e4) + ini - now.min;
    if (falta < antec) return erro(antec >= 60 ? `Agendamentos só com ${hTxt(antec)} de antecedência. Escolha um horário mais tarde.` : 'Esse horário não está mais disponível');
    if (!cabeNoHorario(neg, dia, ini, min)) return erro('Fora do horário de atendimento');
    const proId = await proLivre(env, neg, dia, ini, min, +b.profissional || 0);
    if (!proId) return erro('Ops! Alguém acabou de pegar esse horário. Escolha outro.', 409);
    await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome', neg.id, nome, tel);
    const cli = await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, tel);
    const nomes = sv.map(s => s.nome).join(' + ');
    const r = await run(env, 'INSERT INTO agendamentos(negocio_id,cliente_id,profissional_id,dia,inicio,minutos,servicos,servico_ids,total_centavos,obs,nome_cliente) VALUES(?,?,?,?,?,?,?,?,?,?,?)', neg.id, cli.id, proId, dia, ini, min, nomes, ids.join(','), total, obs, nome);
    await run(env, `UPDATE espera SET status='agendado' WHERE negocio_id=? AND telefone=? AND status IN ('aguardando','avisado')`, neg.id, tel);
    if (b.push) await salvarSub(env, neg.id, 'cliente', b.push, { tel });
    const pro = await one(env, 'SELECT nome FROM profissionais WHERE id=?', proId);
    const ex = extrasDe(neg).auto;
    ctx.waitUntil(Promise.all([
      avisarDonos(env, neg.id, '📅 Novo agendamento', `${nome} · ${diaCurto(dia)} às ${hmS(ini)} · ${nomes}${pro ? ' · ' + pro.nome : ''}`),
      ex.confirmacao ? avisarCliente(env, neg.id, tel, '✅ Horário confirmado', `${neg.nome}: ${diaCurto(dia)} às ${hmS(ini)} · ${nomes}`) : null
    ]));
    return json({ id: r.meta.last_row_id, dia, ini, min, svcs: nomes, total: total / 100, profissional: pro ? pro.nome : '' });
  }
  if (p === '/api/cancelar' && m === 'POST') {
    const b = await corpo(req);
    const ag = await one(env, 'SELECT a.id, a.dia, a.inicio, c.nome FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=? AND a.negocio_id=? AND c.telefone=?', +b.id, neg.id, soDig(b.tel));
    if (!ag) return erro('Agendamento não encontrado', 404);
    await run(env, `UPDATE agendamentos SET status='cancelado' WHERE id=?`, ag.id);
    ctx.waitUntil(Promise.all([avisarDonos(env, neg.id, '❌ Agendamento cancelado', `${ag.nome} cancelou ${diaCurto(ag.dia)} às ${hmS(ag.inicio)}`), avisarEspera(env, neg, ag.dia)]));
    return json({ ok: true });
  }
  if (p === '/api/fidelidade' && m === 'GET') {
    const ex = extrasDe(neg).fidelidade; if (!ex.ativo) return json({ ativo: false });
    const c = await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, soDig(url.searchParams.get('tel')));
    return json({ ativo: true, meta: ex.meta, premio: ex.premio, pontos: c ? await pontosFid(env, neg.id, c.id) : 0 });
  }
  /* ---- assinatura pelo app: agenda as visitas do mês no mesmo dia da semana e horário ---- */
  if (p === '/api/assinatura/planos' && m === 'GET') {
    if (!temR(neg, 'assinaturas')) return json({ planos: [] });
    const pl = await all(env, 'SELECT * FROM planos_ass WHERE negocio_id=? AND ativo=1 AND servico_id>0 ORDER BY preco_c, id', neg.id);
    return json({ planos: pl.map(x => ({ id: x.id, nome: x.nome, preco: x.preco_c / 100, descricao: x.descricao, usos: x.usos_mes || 0, visitas: visitasPlano(x), servico: x.servico_id || 0, servicos: idsPlano(x) })) });
  }
  if ((p === '/api/assinatura/previa' && m === 'GET') || (p === '/api/assinar' && m === 'POST')) {
    if (!temR(neg, 'assinaturas')) return erro('Assinaturas indisponíveis', 403);
    const b = m === 'POST' ? await corpo(req) : Object.fromEntries(url.searchParams);
    const plano = await one(env, 'SELECT * FROM planos_ass WHERE id=? AND negocio_id=? AND ativo=1 AND servico_id>0', +b.plano, neg.id);
    if (!plano) return erro('Escolha um plano');
    const ids = idsPlano(plano);
    const lista = ids.length ? await all(env, `SELECT * FROM servicos WHERE negocio_id=? AND ativo=1 AND id IN (${ids.map(() => '?').join(',')})`, neg.id, ...ids) : [];
    if (!lista.length) return erro('Plano sem serviço incluso');
    const sv = { id: lista.map(x => x.id).join(','), nome: lista.map(x => x.nome).join(' + '), minutos: lista.reduce((a, x) => a + x.minutos, 0) };
    const wd = +b.wd, ini = +b.ini, pref = +b.profissional || 0;
    if (!(wd >= 0 && wd <= 6) || !Number.isInteger(ini)) return erro('Escolha o dia da semana e o horário');
    const now = agoraBR();
    let d = diaValido(b.depois) && b.depois >= now.dia ? addDias(b.depois, 1) : now.dia;
    while (diaSemana(d) !== wd || (d === now.dia && ini < now.min + 30)) d = addDias(d, 1);
    const n = visitasPlano(plano), lim = addDias(now.dia, Math.max(neg.dias_antecedencia || 60, 7 * n + 7)), datas = [];
    for (let k = 0; k < n; k++) {
      const dia = addDias(d, 7 * k);
      let pro = null, motivo = '';
      if (dia > lim) motivo = 'fora do prazo';
      else if (!cabeNoHorario(neg, dia, ini, sv.minutos)) motivo = 'fechado';
      else { pro = await proLivre(env, neg, dia, ini, sv.minutos, pref); if (!pro) motivo = 'ocupado'; }
      datas.push({ dia, ok: !!pro, pro, motivo });
    }
    if (m === 'GET') return json({ datas: datas.map(({ dia, ok, motivo }) => ({ dia, ok, motivo })), servico: sv.nome, min: sv.minutos });
    if (datas.some(x => !x.ok)) return erro('Algum desses dias ficou ocupado. Escolha outro horário.', 409);
    const nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13);
    if (nome.length < 2 || tel.length < 10) return erro('Informe nome e WhatsApp com DDD');
    await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome', neg.id, nome, tel);
    const cli = await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, tel);
    let ass = await one(env, `SELECT * FROM assinaturas WHERE negocio_id=? AND cliente_id=? AND plano_id=? AND status!='cancelada' ORDER BY id DESC`, neg.id, cli.id, plano.id);
    const renova = !!ass;
    if (!ass) { const r = await run(env, `INSERT INTO assinaturas(negocio_id,cliente_id,plano_id,inicio,proximo_venc,status,obs) VALUES(?,?,?,?,?,'pendente',?)`, neg.id, cli.id, plano.id, datas[0].dia, datas[0].dia, 'Assinou pelo app'); ass = { id: r.meta.last_row_id }; }
    const st = datas.map((x, i) => env.DB.prepare(`INSERT INTO agendamentos(negocio_id,cliente_id,profissional_id,dia,inicio,minutos,servicos,servico_ids,total_centavos,obs,origem,nome_cliente) VALUES(?,?,?,?,?,?,?,?,0,?,'assinatura',?)`).bind(neg.id, cli.id, x.pro, x.dia, ini, sv.minutos, sv.nome, sv.id, `Assinatura ${plano.nome} (${i + 1}/${n})`, nome));
    const res = await env.DB.batch(st);
    if (b.push) await salvarSub(env, neg.id, 'cliente', b.push, { tel });
    const pros = await all(env, 'SELECT id, nome FROM profissionais WHERE negocio_id=?', neg.id), pn = id => (pros.find(x => x.id === id) || {}).nome || '';
    const quando = `${wd === 0 || wd === 6 ? 'todo' : 'toda'} ${DIAS_SEM[wd]} às ${hmS(ini)}`;
    ctx.waitUntil(avisarDonos(env, neg.id, renova ? '⭐ Assinatura renovada' : '⭐ Nova assinatura', `${nome} · ${plano.nome} · ${quando} · ${n} horários agendados`));
    return json({ ok: true, renovacao: renova, assinatura: ass.id, plano: plano.nome, preco: plano.preco_c / 100, wd, ini, min: sv.minutos, servico: sv.nome,
      agendamentos: datas.map((x, i) => ({ id: res[i].meta.last_row_id, dia: x.dia, ini, min: sv.minutos, svcs: sv.nome, profissional: pn(x.pro) })) });
  }
  if (p === '/api/espera' && m === 'POST') {
    if (!extrasDe(neg).espera.ativo) return erro('Lista de espera desativada');
    const b = await corpo(req), nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13);
    if (nome.length < 2 || tel.length < 10 || !diaValido(b.dia)) return erro('Informe nome, WhatsApp e o dia');
    const ja = await one(env, `SELECT id FROM espera WHERE negocio_id=? AND telefone=? AND dia=? AND status='aguardando'`, neg.id, tel, b.dia);
    if (!ja) await run(env, 'INSERT INTO espera(negocio_id,nome,telefone,dia,periodo,servico,obs) VALUES(?,?,?,?,?,?,?)', neg.id, nome, tel, b.dia, ['manha', 'tarde', 'noite', 'qualquer'].includes(b.periodo) ? b.periodo : 'qualquer', str(b.servico, 120), str(b.obs, 300));
    if (b.push) await salvarSub(env, neg.id, 'cliente', b.push, { tel });
    ctx.waitUntil(avisarDonos(env, neg.id, '⏳ Lista de espera', `${nome} quer horário em ${diaCurto(b.dia)}`));
    return json({ ok: true });
  }
  if (p === '/api/ia' && m === 'POST') {
    if (!extrasDe(neg).ia.ativo) return erro('Assistente desativado', 403);
    const ip = req.headers.get('cf-connecting-ip') || 'x', hora = Math.floor(Date.now() / 3600e3), k = ip + ':' + hora;
    const n = (_iaUso.get(k) || 0) + 1; _iaUso.set(k, n); if (_iaUso.size > 5000) _iaUso.clear();
    if (n > 40) return json({ resposta: 'Você enviou muitas mensagens. Tente de novo mais tarde ou chame no WhatsApp. 🙂' });
    return json({ resposta: await respostaIA(env, neg, (await corpo(req)).msgs) });
  }
  if (p === '/api/push/chave' && m === 'GET') return json({ chave: (await vapid(env)).pub });
  if (p === '/api/push/inscrever' && m === 'POST') {
    const b = await corpo(req);
    const ok = await salvarSub(env, neg.id, 'cliente', b.sub, { tel: soDig(b.tel).slice(0, 13) });
    if (ok && b.boasVindas) ctx.waitUntil((async () => { const s = await one(env, 'SELECT * FROM push_subs WHERE endpoint=?', b.sub.endpoint); if (s) await enviarPush(env, s, neg.nome, 'Notificações ativadas! Você vai receber a confirmação e os avisos do seu horário. 💈', '/'); })());
    return ok ? json({ ok: true }) : erro('Inscrição inválida');
  }
  if (p === '/api/push/ultimo' && m === 'POST') {
    const b = await corpo(req);
    const s = b.endpoint ? await one(env, 'SELECT titulo, corpo, url FROM push_subs WHERE endpoint=?', String(b.endpoint)) : null;
    const L = (String(neg.nome || 'A').normalize('NFD').replace(/[^A-Za-z]/g, '')[0] || 'A').toUpperCase(), ic = { icone: `/ntf-${L}.png`, badge: `/ntf-b-${L}.png` };
    return json(s && s.titulo ? { titulo: s.titulo, corpo: s.corpo, url: s.url, ...ic } : { titulo: neg.nome, corpo: 'Você tem uma nova notificação.', url: '/', ...ic });
  }

  /* ------------------------- painel ------------------------- */
  if (!p.startsWith('/api/admin/')) return erro('Rota não encontrada', 404);
  if (m !== 'GET' && req.headers.get('x-cd') !== '1') return erro('Requisição inválida', 403);
  if (p === '/api/admin/login' && m === 'POST') {
    const b = await corpo(req);
    const u = await one(env, 'SELECT * FROM usuarios WHERE email=? AND negocio_id=?', str(b.email, 120).toLowerCase(), neg.id);
    if (!u || !igual(await pbkdf2(String(b.senha || ''), u.senha_salt), u.senha_hash)) return erro('E-mail ou senha incorretos', 401);
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([env.DB.prepare('DELETE FROM sessoes WHERE expira<?').bind(Date.now()), env.DB.prepare('INSERT INTO sessoes(token_hash,usuario_id,expira) VALUES(?,?,?)').bind(await sha256(tok), u.id, Date.now() + SESS_DAYS * 864e5)]);
    return json({ ok: true }, 200, { 'set-cookie': cookieSess(tok, SESS_DAYS * 86400) });
  }
  const s = await sessao(env, req);
  if (!s || s.negocio_id !== neg.id) return erro('Faça login', 401);
  const exige = nv => nivel < nv ? erro('Disponível em um plano superior', 403) : null;
  const exigeR = (...ks) => ks.some(k => temR(neg, k)) ? null : erro('Disponível em um plano superior', 403);

  if (p === '/api/admin/logout' && m === 'POST') { SESS_CACHE.delete(await sha256(getCookie(req, 'cd_sess'))); await run(env, 'DELETE FROM sessoes WHERE token_hash=?', await sha256(getCookie(req, 'cd_sess'))); return json({ ok: true }, 200, { 'set-cookie': cookieSess('x', 0) }); }
  if (p === '/api/admin/me' && m === 'GET') {
    const pros = await all(env, 'SELECT * FROM profissionais WHERE negocio_id=? ORDER BY ativo DESC, ordem, id', neg.id);
    const formas = await all(env, 'SELECT * FROM formas_pag WHERE negocio_id=? ORDER BY ativo DESC, ordem, id', neg.id);
    return json({ usuario: { nome: s.nome, email: s.email, papel: s.papel }, negocio: { ...negocioPublico(neg), modelos: neg.modelos, extras: extrasDe(neg) }, profissionais: pros.map(proOut), formas: formas.map(x => crudOut(CRUD.pagamentos, x)), limitePros: LIMITE_PROS[nivel], iaLigada: !!env.AI });
  }
  if (p === '/api/admin/push' && m === 'POST') {
    const b = await corpo(req);
    const ok = await salvarSub(env, neg.id, 'dono', b.sub, { uid: s.uid });
    if (ok) ctx.waitUntil((async () => { const x = await one(env, 'SELECT * FROM push_subs WHERE endpoint=?', b.sub.endpoint); if (x) await enviarPush(env, x, 'Notificações ativadas 🔔', 'Você vai receber um aviso a cada novo agendamento.', '/admin'); })());
    return ok ? json({ ok: true }) : erro('Inscrição inválida');
  }
  if (p === '/api/admin/push/teste' && m === 'POST') {
    const subs = await all(env, `SELECT * FROM push_subs WHERE negocio_id=? AND tipo='dono' AND usuario_id=?`, neg.id, s.uid);
    const r = await Promise.all(subs.map(x => enviarPush(env, x, '🔔 Teste de notificação', 'Se você está vendo isso, está tudo certo!', '/admin')));
    return json({ enviados: r.filter(Boolean).length, aparelhos: subs.length });
  }
  if (p === '/api/admin/negocio' && m === 'PUT') {
    const b = await corpo(req);
    const campos = { nome: 80, slogan: 80, tipo: 40, cidade: 60, endereco: 160, whatsapp: 15, instagram: 200, avaliar_google: 400, capa: 200, logo: 200, modelos: 4000 };
    const sets = [], vals = [];
    for (const [k, mx] of Object.entries(campos)) if (k in b) { sets.push(k + '=?'); vals.push(k === 'whatsapp' ? soDig(b[k]) : str(b[k], mx)); }
    if ('horario' in b) { const h = {}; for (let d = 0; d < 7; d++) h[d] = (b.horario[d] || []).filter(x => Array.isArray(x) && x[0] >= 0 && x[1] <= 1440 && x[0] < x[1]).map(x => [x[0] | 0, x[1] | 0]).slice(0, 4); sets.push('horario=?'); vals.push(JSON.stringify(h)); }
    if ('passo' in b && +b.passo >= 5 && +b.passo <= 720) { sets.push('passo=?'); vals.push(Math.round(+b.passo)); }
    if ('diasAntecedencia' in b) { sets.push('dias_antecedencia=?'); vals.push(int(b.diasAntecedencia, 1, 365)); }
    if ('extras' in b && b.extras && typeof b.extras === 'object') {
      const atual = extrasDe(neg), e = b.extras;
      if (e.auto) Object.assign(atual.auto, { confirmacao: !!e.auto.confirmacao, lembrete: !!e.auto.lembrete, lembreteMin: int(e.auto.lembreteMin, 15, 1440), aniversario: !!e.auto.aniversario, aniversarioMsg: str(e.auto.aniversarioMsg, 300), avaliacao: !!e.auto.avaliacao });
      if (e.fidelidade) Object.assign(atual.fidelidade, { ativo: !!e.fidelidade.ativo, meta: int(e.fidelidade.meta, 2, 50), premio: str(e.fidelidade.premio, 80) || '1 serviço grátis' });
      if (e.espera) Object.assign(atual.espera, { ativo: !!e.espera.ativo, avisarAuto: !!e.espera.avisarAuto });
      if (e.ia) Object.assign(atual.ia, { ativo: !!e.ia.ativo, nome: str(e.ia.nome, 30) || 'Assistente', instrucoes: str(e.ia.instrucoes, 600), info: str(e.ia.info, 2500) });
      if (e.metas) { const pp = {}; for (const [k, v] of Object.entries(e.metas.porPro || {})) if (/^\d+$/.test(k)) pp[k] = Math.max(0, +v || 0); atual.metas = { mensal: Math.max(0, +e.metas.mensal || 0), porPro: pp }; }
      if ('minAntec' in e) atual.minAntec = int(e.minAntec, 0, 2880);
      if (e.tema && temaOk(e.tema.seg)) atual.tema = { seg: e.tema.seg, cor: int(e.tema.cor, 1, 8) };
      if (e.perfil && typeof e.perfil === 'object') { const pf = e.perfil; atual.perfil = { titulo: str(pf.titulo, 120), historia: str(pf.historia, 900), sobre: str(pf.sobre, 600), registro: str(pf.registro, 120), convenios: (Array.isArray(pf.convenios) ? pf.convenios : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20), abordagens: (Array.isArray(pf.abordagens) ? pf.abordagens : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20), depoimentos: (Array.isArray(pf.depoimentos) ? pf.depoimentos : []).slice(0, 6).map(x => [str(x[0], 40), str(x[1], 300)]), galeria: (Array.isArray(pf.galeria) ? pf.galeria : []).map(x => str(x, 200)).filter(x => /^\/f\/\d+$/.test(x)).slice(0, 24) }; }
      sets.push('extras=?'); vals.push(JSON.stringify(atual));
    }
    if (!sets.length) return erro('Nada para salvar');
    if ('nome' in b && str(b.nome).length < 2) return erro('Nome muito curto');
    await run(env, `UPDATE negocios SET ${sets.join(',')} WHERE id=?`, ...vals, neg.id);
    return json({ ok: true });
  }

  // ---- profissionais
  let pr = p.match(/^\/api\/admin\/profissionais(?:\/(\d+))?$/);
  if (pr) {
    if (m === 'GET') return json({ profissionais: (await all(env, 'SELECT * FROM profissionais WHERE negocio_id=? ORDER BY ativo DESC, ordem, id', neg.id)).map(proOut) });
    const b = m === 'DELETE' ? {} : await corpo(req);
    const dados = [str(b.nome, 80), str(b.cargo, 80), str(b.bio, 600), str(b.foto, 200), Math.max(0, Math.min(100, +b.comissaoServ || 0)), Math.max(0, Math.min(100, +b.comissaoProd || 0)), b.ativo === false ? 0 : 1, int(b.ordem, 0, 999)];
    if (m !== 'DELETE' && dados[0].length < 2) return erro('Informe o nome');
    if (m === 'POST' || (m === 'PUT' && b.ativo !== false)) {
      const ativos = (await one(env, 'SELECT COUNT(*) c FROM profissionais WHERE negocio_id=? AND ativo=1 AND id!=?', neg.id, pr[1] ? +pr[1] : 0)).c;
      if (ativos >= limPros(neg)) return erro(`Seu plano permite até ${limPros(neg)} ${limPros(neg) > 1 ? 'profissionais ativos' : 'profissional ativo'}`, 403);
    }
    if (m === 'POST') { const r = await run(env, 'INSERT INTO profissionais(nome,cargo,bio,foto,comissao_serv,comissao_prod,ativo,ordem,negocio_id) VALUES(?,?,?,?,?,?,?,?,?)', ...dados, neg.id); return json({ id: r.meta.last_row_id }); }
    if (m === 'PUT' && pr[1]) { await run(env, 'UPDATE profissionais SET nome=?,cargo=?,bio=?,foto=?,comissao_serv=?,comissao_prod=?,ativo=?,ordem=? WHERE id=? AND negocio_id=?', ...dados, +pr[1], neg.id); return json({ ok: true }); }
  }
  // ---- serviços
  let sv = p.match(/^\/api\/admin\/servicos(?:\/(\d+))?$/);
  if (sv) {
    if (m === 'GET') return json({ servicos: (await all(env, 'SELECT * FROM servicos WHERE negocio_id=? ORDER BY ativo DESC, ordem, id', neg.id)).map(svOut) });
    const b = m === 'DELETE' ? {} : await corpo(req);
    const dados = [str(b.nome, 80), int(b.min || 30, 5, 600), cent(b.preco), ICONES.includes(b.ic) ? b.ic : 'tes', str(b.tag, 30), int(b.ordem, 0, 999), b.ativo === false ? 0 : 1];
    if (m !== 'DELETE' && dados[0].length < 2) return erro('Nome do serviço muito curto');
    if (m === 'POST') { const r = await run(env, 'INSERT INTO servicos(nome,minutos,preco_centavos,icone,tag,ordem,ativo,negocio_id) VALUES(?,?,?,?,?,?,?,?)', ...dados, neg.id); return json({ id: r.meta.last_row_id }); }
    if (m === 'PUT' && sv[1]) { await run(env, 'UPDATE servicos SET nome=?,minutos=?,preco_centavos=?,icone=?,tag=?,ordem=?,ativo=? WHERE id=? AND negocio_id=?', ...dados, +sv[1], neg.id); return json({ ok: true }); }
    if (m === 'DELETE' && sv[1]) { await run(env, 'UPDATE servicos SET ativo=0 WHERE id=? AND negocio_id=?', +sv[1], neg.id); return json({ ok: true }); }
  }
  // ---- cadastros simples
  let cr = p.match(/^\/api\/admin\/(produtos|pagamentos|despesas|planos)(?:\/(\d+))?$/);
  if (cr) {
    const spec = CRUD[cr[1]]; const bl = exigeR(...spec.rec); if (bl) return bl;
    if (m === 'GET') {
      const per = spec.range ? periodo(url) : null;
      const rows = per ? await all(env, `SELECT * FROM ${spec.t} WHERE negocio_id=? AND ${spec.range} BETWEEN ? AND ? ORDER BY ${spec.ord}`, neg.id, per[0], per[1]) : await all(env, `SELECT * FROM ${spec.t} WHERE negocio_id=? ORDER BY ${spec.ord}`, neg.id);
      return json({ itens: rows.map(r => crudOut(spec, r)) });
    }
    if (m === 'DELETE' && cr[2]) { await run(env, spec.soft ? `UPDATE ${spec.t} SET ativo=0 WHERE id=? AND negocio_id=?` : `DELETE FROM ${spec.t} WHERE id=? AND negocio_id=?`, +cr[2], neg.id); return json({ ok: true }); }
    const b = await corpo(req), d = crudIn(spec, b, m === 'PUT');
    if (d.erro) return erro(d.erro);
    if (m === 'POST') {
      const r = await run(env, `INSERT INTO ${spec.t}(${[...d.cols, 'negocio_id'].join(',')}) VALUES(${[...d.vals, 0].map(() => '?').join(',')})`, ...d.vals, neg.id);
      // despesa recorrente: cria os próximos 11 meses
      if (cr[1] === 'despesas' && b.recorrente && diaValido(b.vencimento)) {
        const base = crudIn(spec, { ...b, pago: false, pago_em: '' }, false);
        const vi = base.cols.indexOf('vencimento'), stm = [];
        for (let i = 1; i <= 11; i++) { const v = [...base.vals]; v[vi] = addMes(b.vencimento, i); stm.push(env.DB.prepare(`INSERT INTO despesas(${[...base.cols, 'negocio_id'].join(',')}) VALUES(${[...v, 0].map(() => '?').join(',')})`).bind(...v, neg.id)); }
        await env.DB.batch(stm);
      }
      return json({ id: r.meta.last_row_id });
    }
    if (m === 'PUT' && cr[2]) { if (!d.cols.length) return erro('Nada para salvar'); await run(env, `UPDATE ${spec.t} SET ${d.cols.map(c => c + '=?').join(',')} WHERE id=? AND negocio_id=?`, ...d.vals, +cr[2], neg.id); return json({ ok: true }); }
  }
  // ---- agenda
  let ag = p.match(/^\/api\/admin\/agenda(?:\/(\d+))?$/);
  if (ag) {
    if (m === 'GET') {
      try { await estenderFixos(env, neg); } catch (e) { }
      const per = periodo(url); if (!per) return erro('Período inválido');
      const r = await all(env, `SELECT a.*, COALESCE(NULLIF(a.nome_cliente,''), c.nome) cliente, c.telefone, p.nome profissional, (SELECT id FROM vendas v WHERE v.agendamento_id=a.id AND v.status='ok' LIMIT 1) venda_id FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id LEFT JOIN profissionais p ON p.id=a.profissional_id WHERE a.negocio_id=? AND a.dia BETWEEN ? AND ? ORDER BY a.dia, a.inicio`, neg.id, per[0], per[1]);
      const bl = [...await all(env, 'SELECT * FROM bloqueios WHERE negocio_id=? AND dia BETWEEN ? AND ? ORDER BY dia, inicio', neg.id, per[0], per[1]), ...await blFixos(env, neg.id, per[0], per[1])];
      return json({ agendamentos: r.map(a => ({ ...a, total: a.total_centavos / 100 })), bloqueios: bl });
    }
    if (m === 'POST') {
      const b = await corpo(req), dia = b.dia, ini = +b.ini;
      let nome = str(b.nome, 80), tel = soDig(b.tel).slice(0, 13), assV = null;
      if (+b.assinatura) { assV = await one(env, `SELECT a.id, c.nome, c.telefone FROM assinaturas a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=? AND a.negocio_id=? AND a.status!='cancelada'`, +b.assinatura, neg.id); if (!assV) return erro('Assinatura não encontrada'); nome = assV.nome; tel = assV.telefone; }
      if (!diaValido(dia) || !Number.isInteger(ini)) return erro('Data ou horário inválido');
      if (nome.length < 2) return erro('Informe o nome do cliente');
      const ids = (b.servicos || []).map(Number).filter(Boolean);
      const lista = ids.length ? await all(env, `SELECT * FROM servicos WHERE negocio_id=? AND id IN (${ids.map(() => '?').join(',')})`, neg.id, ...ids) : [];
      if (!lista.length) return erro('Escolha pelo menos um serviço');
      const min = lista.reduce((a, x) => a + x.minutos, 0), total = assV ? 0 : lista.reduce((a, x) => a + x.preco_centavos, 0);
      let proId = +b.profissional || 0;
      if (proId) { if (conflita(await ocupados(env, neg.id, dia, proId), ini, min) && !b.forcar) return erro('Esse profissional já tem agendamento nesse horário', 409); }
      else { proId = await proLivre(env, neg, dia, ini, min, 0); if (!proId) { if (!b.forcar) return erro('Já existe um agendamento nesse horário', 409); proId = (await one(env, 'SELECT id FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem,id LIMIT 1', neg.id))?.id || null; } }
      const telOk = tel.length >= 10 ? tel : 'sem-' + Date.now();
      await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome', neg.id, nome, telOk);
      const cli = await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, telOk);
      const dup = await one(env, `SELECT id FROM agendamentos WHERE negocio_id=? AND cliente_id=? AND dia=? AND inicio=? AND status NOT IN ('cancelado','faltou') AND criado_em >= datetime('now','-10 minutes')`, neg.id, cli.id, dia, ini);
      if (dup) return json({ id: dup.id, repetido: true });
      const r = await run(env, `INSERT INTO agendamentos(negocio_id,cliente_id,profissional_id,dia,inicio,minutos,servicos,servico_ids,total_centavos,obs,origem,nome_cliente) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, neg.id, cli.id, proId, dia, ini, min, lista.map(x => x.nome).join(' + '), ids.join(','), total, str(b.obs, 300), assV ? 'assinatura' : 'painel', (assV && str(b.nomeAg, 80).length >= 2) ? str(b.nomeAg, 80) : nome);
      return json({ id: r.meta.last_row_id });
    }
    if (m === 'PUT' && ag[1]) {
      const b = await corpo(req), at = await one(env, 'SELECT * FROM agendamentos WHERE id=? AND negocio_id=?', +ag[1], neg.id);
      if (!at) return erro('Agendamento não encontrado', 404);
      const dia = b.dia, ini = +b.ini;
      if (!diaValido(dia) || !Number.isInteger(ini)) return erro('Data ou horário inválido');
      let min = at.minutos, total = at.total_centavos, nomes = at.servicos, sids = at.servico_ids;
      const ids = (Array.isArray(b.servicos) ? b.servicos : []).map(Number).filter(Boolean);
      if (ids.length && ids.join(',') !== at.servico_ids) {
        const lista = await all(env, `SELECT * FROM servicos WHERE negocio_id=? AND id IN (${ids.map(() => '?').join(',')})`, neg.id, ...ids);
        if (!lista.length) return erro('Escolha pelo menos um serviço');
        min = lista.reduce((a, x) => a + x.minutos, 0); nomes = lista.map(x => x.nome).join(' + '); sids = lista.map(x => x.id).join(',');
        total = at.origem === 'assinatura' ? 0 : lista.reduce((a, x) => a + x.preco_centavos, 0);
      }
      let proId = +b.profissional || 0;
      if (proId) { if (conflita(await ocupados(env, neg.id, dia, proId, at.id), ini, min) && !b.forcar) return erro('Esse profissional já tem agendamento nesse horário', 409); }
      else {
        const pros = await all(env, 'SELECT id FROM profissionais WHERE negocio_id=? AND ativo=1 ORDER BY ordem, id', neg.id);
        const ordem = at.profissional_id ? [at.profissional_id, ...pros.map(x => x.id).filter(x => x !== at.profissional_id)] : pros.map(x => x.id);
        proId = 0; for (const pid of ordem) if (!conflita(await ocupados(env, neg.id, dia, pid, at.id), ini, min)) { proId = pid; break; }
        if (!proId) { if (!b.forcar) return erro('Já existe um agendamento nesse horário', 409); proId = at.profissional_id || ordem[0] || null; }
      }
      const mudouHora = dia !== at.dia || ini !== at.inicio;
      await run(env, `UPDATE agendamentos SET dia=?, inicio=?, minutos=?, profissional_id=?, servicos=?, servico_ids=?, total_centavos=?, obs=?, status=CASE WHEN status='cancelado' THEN 'confirmado' ELSE status END${mudouHora ? ', lembrete=0, lembrete_auto=0' : ''} WHERE id=?`,
        dia, ini, min, proId, nomes, sids, total, 'obs' in b ? str(b.obs, 300) : at.obs, at.id);
      if (mudouHora) {
        const c = await one(env, 'SELECT telefone FROM clientes WHERE id=?', at.cliente_id);
        if (c) ctx.waitUntil(avisarCliente(env, neg.id, c.telefone, '🔁 Horário alterado', `${neg.nome}: seu horário agora é ${diaCurto(dia)} às ${hmS(ini)}`));
      }
      return json({ ok: true });
    }
    if (m === 'DELETE' && ag[1]) {
      const v = await one(env, `SELECT id FROM vendas WHERE agendamento_id=? AND status='ok' LIMIT 1`, +ag[1]);
      if (v) return erro('Esse atendimento já foi lançado no caixa. Estorne a venda antes de apagar.');
      await run(env, 'DELETE FROM agendamentos WHERE id=? AND negocio_id=?', +ag[1], neg.id);
      return json({ ok: true });
    }
    if (m === 'PATCH' && ag[1]) {
      const b = await corpo(req), sets = [], vals = [];
      if (b.status && ['confirmado', 'atendido', 'faltou', 'cancelado'].includes(b.status)) { sets.push('status=?'); vals.push(b.status); }
      if ('lembrete' in b) { sets.push('lembrete=?'); vals.push(b.lembrete ? 1 : 0); }
      if (!sets.length) return erro('Nada para alterar');
      await run(env, `UPDATE agendamentos SET ${sets.join(',')} WHERE id=? AND negocio_id=?`, ...vals, +ag[1], neg.id);
      if (b.status === 'cancelado') {
        const info = await one(env, 'SELECT a.dia, a.inicio, c.telefone FROM agendamentos a JOIN clientes c ON c.id=a.cliente_id WHERE a.id=?', +ag[1]);
        if (info) ctx.waitUntil(Promise.all([avisarCliente(env, neg.id, info.telefone, 'Horário cancelado', `${neg.nome} cancelou seu horário de ${diaCurto(info.dia)} às ${hmS(info.inicio)}. Toque para remarcar.`), avisarEspera(env, neg, info.dia)]));
      }
      return json({ ok: true });
    }
  }
  const bfx = p.match(/^\/api\/admin\/bloqfixos(?:\/(\d+))?(\/liberar)?$/);
  if (bfx) {
    if (m === 'GET') return json({ itens: await all(env, 'SELECT * FROM bloq_fixos WHERE negocio_id=? ORDER BY inicio', neg.id) });
    if (m === 'POST' && !bfx[1]) {
      const b = await corpo(req), dias = (Array.isArray(b.dias) ? b.dias : []).map(Number).filter(x => x >= 0 && x <= 6);
      if (!dias.length || !(+b.ini < +b.fim)) return erro('Escolha os dias e o período');
      const r = await run(env, 'INSERT INTO bloq_fixos(negocio_id,dias,inicio,fim,motivo,profissional_id,desde) VALUES(?,?,?,?,?,?,?)', neg.id, [...new Set(dias)].join(','), +b.ini, +b.fim, str(b.motivo, 80), +b.profissional || null, diaValido(b.desde) ? b.desde : agoraBR().dia);
      return json({ id: r.meta.last_row_id });
    }
    const f = bfx[1] && await one(env, 'SELECT * FROM bloq_fixos WHERE id=? AND negocio_id=?', +bfx[1], neg.id);
    if (!f) return erro('Bloqueio não encontrado', 404);
    if (m === 'POST' && bfx[2]) {
      const b = await corpo(req); if (!diaValido(b.dia)) return erro('Dia inválido');
      const pul = new Set(String(f.pulos || '').split(',').filter(Boolean)); pul.add(b.dia);
      await run(env, 'UPDATE bloq_fixos SET pulos=? WHERE id=?', [...pul].sort().filter(x => x >= addDias(agoraBR().dia, -60)).join(','), f.id);
      ctx.waitUntil(avisarEspera(env, neg, b.dia));
      return json({ ok: true });
    }
    if (m === 'DELETE') { await run(env, 'DELETE FROM bloq_fixos WHERE id=? AND negocio_id=?', f.id, neg.id); return json({ ok: true }); }
  }
  let bq = p.match(/^\/api\/admin\/bloqueios(?:\/(\d+))?$/);
  if (bq) {
    if (m === 'POST') { const b = await corpo(req); if (!diaValido(b.dia) || !(+b.ini < +b.fim)) return erro('Período inválido'); const dup = await one(env, 'SELECT id FROM bloqueios WHERE negocio_id=? AND dia=? AND inicio=? AND fim=? AND COALESCE(profissional_id,0)=?', neg.id, b.dia, +b.ini, +b.fim, +b.profissional || 0); if (dup) return json({ id: dup.id, dup: 1 }); const r = await run(env, 'INSERT INTO bloqueios(negocio_id,dia,inicio,fim,motivo,profissional_id) VALUES(?,?,?,?,?,?)', neg.id, b.dia, +b.ini, +b.fim, str(b.motivo, 80), +b.profissional || null); return json({ id: r.meta.last_row_id }); }
    if (m === 'DELETE' && bq[1]) { const x = await one(env, 'SELECT dia FROM bloqueios WHERE id=? AND negocio_id=?', +bq[1], neg.id); await run(env, 'DELETE FROM bloqueios WHERE id=? AND negocio_id=?', +bq[1], neg.id); if (x) ctx.waitUntil(avisarEspera(env, neg, x.dia)); return json({ ok: true }); }
  }
  // ---- clientes
  let cl = p.match(/^\/api\/admin\/clientes(?:\/(\d+))?$/);
  if (cl) {
    if (m === 'GET' && !cl[1]) {
      const r = await all(env, `SELECT c.id, c.nome, c.telefone, c.nascimento, c.obs, c.criado_em, COUNT(a.id) visitas, MAX(a.dia) ultima, COALESCE(SUM(CASE WHEN a.status!='cancelado' THEN a.total_centavos END),0)/100.0 gasto,
        (SELECT COUNT(*) FROM push_subs ps WHERE ps.negocio_id=c.negocio_id AND ps.tipo='cliente' AND ps.telefone=c.telefone) app
        FROM clientes c LEFT JOIN agendamentos a ON a.cliente_id=c.id WHERE c.negocio_id=? GROUP BY c.id ORDER BY ultima DESC NULLS LAST, c.nome`, neg.id);
      return json({ clientes: r });
    }
    if (m === 'GET' && cl[1]) {
      const c = await one(env, 'SELECT * FROM clientes WHERE id=? AND negocio_id=?', +cl[1], neg.id); if (!c) return erro('Cliente não encontrado', 404);
      const ags = await all(env, 'SELECT a.*, p.nome profissional FROM agendamentos a LEFT JOIN profissionais p ON p.id=a.profissional_id WHERE a.cliente_id=? ORDER BY a.dia DESC, a.inicio DESC LIMIT 50', c.id);
      const vds = await all(env, `SELECT v.*, f.nome forma FROM vendas v LEFT JOIN formas_pag f ON f.id=v.forma_id WHERE v.cliente_id=? AND v.status='ok' ORDER BY v.dia DESC LIMIT 50`, c.id);
      const ass = await one(env, `SELECT a.*, p.nome plano FROM assinaturas a JOIN planos_ass p ON p.id=a.plano_id WHERE a.cliente_id=? AND a.status!='cancelada' ORDER BY a.id DESC`, c.id);
      const fx = extrasDe(neg).fidelidade;
      return json({ cliente: c, agendamentos: ags.map(a => ({ ...a, total: reais(a.total_centavos) })), vendas: vds.map(v => ({ ...v, total: reais(v.total_c) })), assinatura: ass, fidelidade: fx.ativo ? { meta: fx.meta, pontos: await pontosFid(env, neg.id, c.id) } : null });
    }
    const b = await corpo(req), nome = str(b.nome, 80), tel = soDig(b.telefone).slice(0, 13), nasc = diaValido(b.nascimento) ? b.nascimento : '';
    if (nome.length < 2) return erro('Informe o nome');
    try {
      if (m === 'POST') { const r = await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone,nascimento,obs) VALUES(?,?,?,?,?)', neg.id, nome, tel.length >= 10 ? tel : 'sem-' + Date.now(), nasc, str(b.obs, 500)); return json({ id: r.meta.last_row_id }); }
      if (m === 'PUT' && cl[1]) { await run(env, 'UPDATE clientes SET nome=?, telefone=?, nascimento=?, obs=? WHERE id=? AND negocio_id=?', nome, tel.length >= 10 ? tel : (await one(env, 'SELECT telefone FROM clientes WHERE id=?', +cl[1])).telefone, nasc, str(b.obs, 500), +cl[1], neg.id); return json({ ok: true }); }
    } catch (e) { return erro('Já existe um cliente com esse WhatsApp'); }
  }
  // ---- caixa / vendas
  let vd = p.match(/^\/api\/admin\/vendas(?:\/(\d+))?$/);
  if (vd) {
    const bl = exigeR('caixa'); if (bl) return bl;
    if (m === 'GET') {
      const per = periodo(url); if (!per) return erro('Período inválido');
      const v = await all(env, `SELECT v.*, c.nome cliente, p.nome profissional, f.nome forma FROM vendas v LEFT JOIN clientes c ON c.id=v.cliente_id LEFT JOIN profissionais p ON p.id=v.profissional_id LEFT JOIN formas_pag f ON f.id=v.forma_id WHERE v.negocio_id=? AND v.dia BETWEEN ? AND ? ORDER BY v.dia DESC, v.id DESC`, neg.id, per[0], per[1]);
      const it = v.length ? await all(env, `SELECT * FROM venda_itens WHERE negocio_id=? AND venda_id IN (${v.map(() => '?').join(',')})`, neg.id, ...v.map(x => x.id)) : [];
      return json({ vendas: v.map(x => ({ ...x, subtotal: reais(x.subtotal_c), desconto: reais(x.desconto_c), total: reais(x.total_c), taxa: reais(x.taxa_c), itens: it.filter(i => i.venda_id === x.id).map(i => ({ ...i, preco: reais(i.preco_c) })) })) });
    }
    if (m === 'POST') {
      const b = await corpo(req), now = agoraBR();
      const dia = diaValido(b.dia) ? b.dia : now.dia;
      const forma = await one(env, 'SELECT * FROM formas_pag WHERE id=? AND negocio_id=?', +b.forma, neg.id); if (!forma) return erro('Escolha a forma de pagamento');
      const proId = +b.profissional || null;
      const itensIn = (Array.isArray(b.itens) ? b.itens : []).slice(0, 40); if (!itensIn.length) return erro('Adicione pelo menos um item');
      const itens = [];
      for (const i of itensIn) {
        const qtd = int(i.qtd || 1, 1, 999);
        if (i.tipo === 'servico') { const x = await one(env, 'SELECT * FROM servicos WHERE id=? AND negocio_id=?', +i.id, neg.id); if (!x) return erro('Serviço inválido'); itens.push({ tipo: 'servico', ref: x.id, nome: x.nome, qtd, preco: i.preco != null ? cent(i.preco) : x.preco_centavos, custo: 0, pro: +i.profissional || proId }); }
        else if (i.tipo === 'produto') { const x = await one(env, 'SELECT * FROM produtos WHERE id=? AND negocio_id=?', +i.id, neg.id); if (!x) return erro('Produto inválido'); itens.push({ tipo: 'produto', ref: x.id, nome: x.nome, qtd, preco: i.preco != null ? cent(i.preco) : x.preco_c, custo: x.custo_c, pro: +i.profissional || proId }); }
        else if (i.tipo === 'avulso') { const nm = str(i.nome, 80); if (nm.length < 2) return erro('Item sem nome'); itens.push({ tipo: 'servico', ref: null, nome: nm, qtd, preco: cent(i.preco), custo: 0, pro: +i.profissional || proId }); }
      }
      const subtotal = itens.reduce((s, i) => s + i.preco * i.qtd, 0), desconto = Math.min(subtotal, cent(b.desconto)), total = subtotal - desconto, taxa = Math.round(total * (forma.taxa || 0) / 100);
      let cliId = +b.cliente || null;
      if (!cliId && str(b.clienteNome).length >= 2) {
        const tel = soDig(b.clienteTel); const telOk = tel.length >= 10 ? tel : 'sem-' + Date.now();
        await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome', neg.id, str(b.clienteNome, 80), telOk);
        cliId = (await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, telOk)).id;
      }
      const agId = +b.agendamento || null;
      const r = await run(env, 'INSERT INTO vendas(negocio_id,dia,hora,cliente_id,profissional_id,agendamento_id,forma_id,subtotal_c,desconto_c,total_c,taxa_c,obs) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', neg.id, dia, now.min, cliId, proId, agId, forma.id, subtotal, desconto, total, taxa, str(b.obs, 300));
      const vid = r.meta.last_row_id, stm = [];
      for (const i of itens) {
        stm.push(env.DB.prepare('INSERT INTO venda_itens(venda_id,negocio_id,tipo,ref_id,nome,qtd,preco_c,custo_c,profissional_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(vid, neg.id, i.tipo, i.ref, i.nome, i.qtd, i.preco, i.custo, i.pro));
        if (i.tipo === 'produto') { stm.push(env.DB.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=?').bind(i.qtd, i.ref)); stm.push(env.DB.prepare(`INSERT INTO estoque_mov(negocio_id,produto_id,tipo,qtd,custo_c,obs,dia) VALUES(?,?,'venda',?,?,?,?)`).bind(neg.id, i.ref, i.qtd, i.custo, 'Venda #' + vid, dia)); }
      }
      if (agId) stm.push(env.DB.prepare(`UPDATE agendamentos SET status='atendido' WHERE id=? AND negocio_id=?`).bind(agId, neg.id));
      await env.DB.batch(stm);
      return json({ id: vid, total: reais(total) });
    }
    if (m === 'DELETE' && vd[1]) {
      const v = await one(env, `SELECT * FROM vendas WHERE id=? AND negocio_id=? AND status='ok'`, +vd[1], neg.id); if (!v) return erro('Venda não encontrada', 404);
      const it = await all(env, `SELECT * FROM venda_itens WHERE venda_id=? AND tipo='produto'`, v.id), stm = [env.DB.prepare(`UPDATE vendas SET status='estornada' WHERE id=?`).bind(v.id)];
      for (const i of it) { stm.push(env.DB.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=?').bind(i.qtd, i.ref_id)); stm.push(env.DB.prepare(`INSERT INTO estoque_mov(negocio_id,produto_id,tipo,qtd,obs,dia) VALUES(?,?,'estorno',?,?,?)`).bind(neg.id, i.ref_id, i.qtd, 'Estorno venda #' + v.id, agoraBR().dia)); }
      await env.DB.batch(stm);
      return json({ ok: true });
    }
  }
  // ---- estoque
  if (p === '/api/admin/estoque' && m === 'GET') {
    const bl = exigeR('estoque'); if (bl) return bl;
    const mov = await all(env, `SELECT e.*, p.nome produto FROM estoque_mov e JOIN produtos p ON p.id=e.produto_id WHERE e.negocio_id=? ORDER BY e.id DESC LIMIT 100`, neg.id);
    return json({ movimentos: mov.map(x => ({ ...x, custo: reais(x.custo_c) })) });
  }
  if (p === '/api/admin/estoque' && m === 'POST') {
    const bl = exigeR('estoque'); if (bl) return bl;
    const b = await corpo(req), pd = await one(env, 'SELECT * FROM produtos WHERE id=? AND negocio_id=?', +b.produto, neg.id); if (!pd) return erro('Produto inválido');
    const tipo = ['entrada', 'saida', 'ajuste'].includes(b.tipo) ? b.tipo : 'entrada', qtd = int(b.qtd, 0, 99999), custo = b.custo != null && b.custo !== '' ? cent(b.custo) : pd.custo_c, dia = agoraBR().dia;
    if (tipo !== 'ajuste' && !qtd) return erro('Informe a quantidade');
    const novo = tipo === 'entrada' ? pd.estoque + qtd : tipo === 'saida' ? pd.estoque - qtd : qtd;
    await env.DB.batch([
      env.DB.prepare('UPDATE produtos SET estoque=?' + (tipo === 'entrada' && b.custo ? ', custo_c=?' : '') + ' WHERE id=?').bind(...(tipo === 'entrada' && b.custo ? [novo, custo, pd.id] : [novo, pd.id])),
      env.DB.prepare('INSERT INTO estoque_mov(negocio_id,produto_id,tipo,qtd,custo_c,obs,dia) VALUES(?,?,?,?,?,?,?)').bind(neg.id, pd.id, tipo, tipo === 'ajuste' ? novo - pd.estoque : qtd, tipo === 'entrada' ? custo : 0, str(b.obs, 120), dia)
    ]);
    return json({ estoque: novo });
  }
  // ---- comissões
  if (p === '/api/admin/comissoes' && m === 'GET') {
    const bl = exigeR('comissoes'); if (bl) return bl;
    const per = periodo(url); if (!per) return erro('Período inválido');
    const rel = await relatorio(env, neg.id, per[0], per[1]);
    const lanc = await all(env, `SELECT l.*, p.nome profissional FROM comissao_lanc l JOIN profissionais p ON p.id=l.profissional_id WHERE l.negocio_id=? AND l.dia BETWEEN ? AND ? ORDER BY l.dia DESC, l.id DESC`, neg.id, per[0], per[1]);
    return json({ profissionais: rel.profissionais, lancamentos: lanc.map(l => ({ ...l, valor: reais(l.valor_c) })) });
  }
  let lc = p.match(/^\/api\/admin\/comissoes\/lanc(?:\/(\d+))?$/);
  if (lc) {
    const bl = exigeR('comissoes'); if (bl) return bl;
    if (m === 'POST') { const b = await corpo(req); if (!['vale', 'pagamento', 'bonus'].includes(b.tipo) || !cent(b.valor)) return erro('Informe tipo e valor'); const pro = await one(env, 'SELECT id FROM profissionais WHERE id=? AND negocio_id=?', +b.profissional, neg.id); if (!pro) return erro('Profissional inválido'); const r = await run(env, 'INSERT INTO comissao_lanc(negocio_id,profissional_id,tipo,valor_c,dia,obs) VALUES(?,?,?,?,?,?)', neg.id, pro.id, b.tipo, cent(b.valor), diaValido(b.dia) ? b.dia : agoraBR().dia, str(b.obs, 200)); return json({ id: r.meta.last_row_id }); }
    if (m === 'DELETE' && lc[1]) { await run(env, 'DELETE FROM comissao_lanc WHERE id=? AND negocio_id=?', +lc[1], neg.id); return json({ ok: true }); }
  }
  // ---- assinaturas
  const asf = p.match(/^\/api\/admin\/assinaturas\/(\d+)\/fixo$/);
  if (asf && m === 'POST') {
    const bl = exigeR('assinaturas'); if (bl) return bl;
    const a = await one(env, 'SELECT * FROM assinaturas WHERE id=? AND negocio_id=?', +asf[1], neg.id); if (!a) return erro('Assinatura não encontrada', 404);
    const b = await corpo(req), hoje = agoraBR().dia;
    if (b.remover) {
      await run(env, `UPDATE assinaturas SET fixo='' WHERE id=?`, a.id);
      const r = await run(env, `UPDATE agendamentos SET status='cancelado' WHERE negocio_id=? AND cliente_id=? AND origem='assinatura' AND obs LIKE 'Horário fixo%' AND dia>=? AND status NOT IN ('atendido','cancelado','faltou')`, neg.id, a.cliente_id, hoje);
      return json({ ok: true, removidos: r.meta.changes || 0 });
    }
    const wd = +b.wd, ini = +b.ini;
    if (!(wd >= 0 && wd <= 6) || !Number.isInteger(ini) || ini < 0 || ini > 1439) return erro('Escolha o dia da semana e o horário');
    const antigo = a.fixo;
    a.fixo = JSON.stringify({ wd, ini, pro: +b.profissional || 0 });
    if (antigo && antigo !== a.fixo) await run(env, `UPDATE agendamentos SET status='cancelado' WHERE negocio_id=? AND cliente_id=? AND origem='assinatura' AND obs LIKE 'Horário fixo%' AND dia>=? AND status NOT IN ('atendido','cancelado','faltou')`, neg.id, a.cliente_id, hoje);
    await run(env, 'UPDATE assinaturas SET fixo=? WHERE id=?', a.fixo, a.id);
    const r = await gerarFixo(env, neg, a);
    if (r.erro) return erro(r.erro);
    return json({ ok: true, ...r });
  }
  let as = p.match(/^\/api\/admin\/assinaturas(?:\/(\d+))?(\/pagar)?$/);
  if (as) {
    const bl = exigeR('assinaturas'); if (bl) return bl;
    if (m === 'GET') {
      const ini = agoraBR().dia.slice(0, 8) + '01';
      const r = await all(env, `SELECT a.*, c.nome cliente, c.telefone, p.nome plano, p.preco_c, p.usos_mes,
        (SELECT COUNT(*) FROM agendamentos g WHERE g.cliente_id=a.cliente_id AND g.status='atendido' AND g.origem='assinatura' AND g.dia>=?) usos,
        (SELECT MAX(dia) FROM ass_pagamentos x WHERE x.assinatura_id=a.id) ultimo_pag
        FROM assinaturas a JOIN clientes c ON c.id=a.cliente_id JOIN planos_ass p ON p.id=a.plano_id WHERE a.negocio_id=? ORDER BY a.status, a.proximo_venc`, ini, neg.id);
      return json({ assinaturas: r.map(x => ({ ...x, preco: reais(x.preco_c) })) });
    }
    if (m === 'POST' && as[2]) {
      const b = await corpo(req), a = await one(env, 'SELECT a.*, p.preco_c FROM assinaturas a JOIN planos_ass p ON p.id=a.plano_id WHERE a.id=? AND a.negocio_id=?', +as[1], neg.id); if (!a) return erro('Assinatura não encontrada', 404);
      const forma = await one(env, 'SELECT * FROM formas_pag WHERE id=? AND negocio_id=?', +b.forma, neg.id), valor = b.valor != null && b.valor !== '' ? cent(b.valor) : a.preco_c, dia = diaValido(b.dia) ? b.dia : agoraBR().dia;
      await env.DB.batch([env.DB.prepare('INSERT INTO ass_pagamentos(negocio_id,assinatura_id,valor_c,dia,forma_id,taxa_c) VALUES(?,?,?,?,?,?)').bind(neg.id, a.id, valor, dia, forma ? forma.id : null, forma ? Math.round(valor * forma.taxa / 100) : 0), env.DB.prepare(`UPDATE assinaturas SET proximo_venc=?, status='ativa' WHERE id=?`).bind(addMes(a.proximo_venc, 1), a.id)]);
      return json({ ok: true });
    }
    if (m === 'POST') {
      const b = await corpo(req), plano = await one(env, 'SELECT * FROM planos_ass WHERE id=? AND negocio_id=?', +b.plano, neg.id); if (!plano) return erro('Escolha o plano');
      let cliId = +b.cliente || null;
      if (!cliId) { const nome = str(b.clienteNome, 80), tel = soDig(b.clienteTel); if (nome.length < 2 || tel.length < 10) return erro('Informe nome e WhatsApp do cliente'); await run(env, 'INSERT INTO clientes(negocio_id,nome,telefone) VALUES(?,?,?) ON CONFLICT(negocio_id,telefone) DO UPDATE SET nome=excluded.nome', neg.id, nome, tel); cliId = (await one(env, 'SELECT id FROM clientes WHERE negocio_id=? AND telefone=?', neg.id, tel)).id; }
      const inicio = diaValido(b.inicio) ? b.inicio : agoraBR().dia;
      const r = await run(env, 'INSERT INTO assinaturas(negocio_id,cliente_id,plano_id,inicio,proximo_venc,obs) VALUES(?,?,?,?,?,?)', neg.id, cliId, plano.id, inicio, inicio, str(b.obs, 300));
      return json({ id: r.meta.last_row_id });
    }
    if (m === 'DELETE' && as[1] && !as[2]) {
      const a = await one(env, 'SELECT * FROM assinaturas WHERE id=? AND negocio_id=?', +as[1], neg.id); if (!a) return erro('Assinatura não encontrada', 404);
      const outra = await one(env, `SELECT id FROM assinaturas WHERE negocio_id=? AND cliente_id=? AND id!=? AND status IN ('ativa','pendente')`, neg.id, a.cliente_id, a.id);
      let canc = 0;
      if (!outra) { const r = await run(env, `UPDATE agendamentos SET status='cancelado' WHERE negocio_id=? AND cliente_id=? AND origem='assinatura' AND dia>=? AND status NOT IN ('atendido','cancelado','faltou')`, neg.id, a.cliente_id, agoraBR().dia); canc = r.meta.changes || 0; }
      await run(env, 'DELETE FROM assinaturas WHERE id=? AND negocio_id=?', a.id, neg.id); // pagamentos já recebidos continuam no faturamento
      return json({ ok: true, cancelados: canc });
    }
    if (m === 'PUT' && as[1]) { const b = await corpo(req); const sets = [], vals = []; if (['ativa', 'pendente', 'pausada', 'cancelada'].includes(b.status)) { sets.push('status=?'); vals.push(b.status); } if (diaValido(b.proximo_venc)) { sets.push('proximo_venc=?'); vals.push(b.proximo_venc); } if ('obs' in b) { sets.push('obs=?'); vals.push(str(b.obs, 300)); } if (!sets.length) return erro('Nada para salvar'); await run(env, `UPDATE assinaturas SET ${sets.join(',')} WHERE id=? AND negocio_id=?`, ...vals, +as[1], neg.id); return json({ ok: true }); }
  }
  // ---- relatório
  if (p === '/api/admin/relatorio' && m === 'GET') { const bl = exigeR('relatorios'); if (bl) return bl; const per = periodo(url); if (!per) return erro('Período inválido'); return json(await relatorio(env, neg.id, per[0], per[1])); }
  // ---- fidelidade
  if (p === '/api/admin/fidelidade' && m === 'GET') {
    const bl = exigeR('fidelidade'); if (bl) return bl;
    const fx = extrasDe(neg).fidelidade, cls = await all(env, 'SELECT id, nome, telefone FROM clientes WHERE negocio_id=?', neg.id), out = [];
    for (const c of cls) { const pts = await pontosFid(env, neg.id, c.id); if (pts > 0) out.push({ ...c, pontos: pts }); }
    const resg = await all(env, 'SELECT r.*, c.nome FROM fid_resgates r JOIN clientes c ON c.id=r.cliente_id WHERE r.negocio_id=? ORDER BY r.id DESC LIMIT 30', neg.id);
    return json({ meta: fx.meta, premio: fx.premio, clientes: out.sort((a, b) => b.pontos - a.pontos), resgates: resg });
  }
  if (p === '/api/admin/fidelidade/resgatar' && m === 'POST') {
    const bl = exigeR('fidelidade'); if (bl) return bl;
    const b = await corpo(req), fx = extrasDe(neg).fidelidade, c = await one(env, 'SELECT id FROM clientes WHERE id=? AND negocio_id=?', +b.cliente, neg.id); if (!c) return erro('Cliente inválido');
    if (await pontosFid(env, neg.id, c.id) < fx.meta) return erro('O cliente ainda não completou o cartão');
    await run(env, 'INSERT INTO fid_resgates(negocio_id,cliente_id,dia,premio) VALUES(?,?,?,?)', neg.id, c.id, agoraBR().dia, fx.premio);
    return json({ ok: true });
  }
  // ---- lista de espera
  let es = p.match(/^\/api\/admin\/espera(?:\/(\d+))?$/);
  if (es) {
    const bl = exigeR('espera'); if (bl) return bl;
    if (m === 'GET') return json({ espera: await all(env, `SELECT * FROM espera WHERE negocio_id=? AND (status IN ('aguardando','avisado') OR dia>=?) ORDER BY CASE status WHEN 'aguardando' THEN 0 WHEN 'avisado' THEN 1 ELSE 2 END, dia, id`, neg.id, addDias(agoraBR().dia, -7)) });
    if (m === 'POST') { const b = await corpo(req), nome = str(b.nome, 80), tel = soDig(b.tel); if (nome.length < 2 || !diaValido(b.dia)) return erro('Informe nome e dia'); const r = await run(env, 'INSERT INTO espera(negocio_id,nome,telefone,dia,periodo,servico,obs) VALUES(?,?,?,?,?,?,?)', neg.id, nome, tel, b.dia, ['manha', 'tarde', 'noite', 'qualquer'].includes(b.periodo) ? b.periodo : 'qualquer', str(b.servico, 120), str(b.obs, 300)); return json({ id: r.meta.last_row_id }); }
    if (m === 'PATCH' && es[1]) { const b = await corpo(req); if (!['aguardando', 'avisado', 'agendado', 'cancelado'].includes(b.status)) return erro('Status inválido'); await run(env, 'UPDATE espera SET status=? WHERE id=? AND negocio_id=?', b.status, +es[1], neg.id); return json({ ok: true }); }
    if (m === 'DELETE' && es[1]) { await run(env, 'DELETE FROM espera WHERE id=? AND negocio_id=?', +es[1], neg.id); return json({ ok: true }); }
  }
  // ---- campanhas
  if (p === '/api/admin/campanhas/segmento' && m === 'GET') {
    const bl = exigeR('campanhas'); if (bl) return bl;
    return json({ clientes: await segmento(env, neg.id, url.searchParams.get('tipo'), url.searchParams) });
  }
  let cp = p.match(/^\/api\/admin\/campanhas(?:\/(\d+))?$/);
  if (cp) {
    const bl = exigeR('campanhas'); if (bl) return bl;
    if (m === 'GET') return json({ campanhas: await all(env, 'SELECT * FROM campanhas WHERE negocio_id=? ORDER BY id DESC LIMIT 50', neg.id) });
    if (m === 'POST') {
      const b = await corpo(req), msg = str(b.mensagem, 600), nome = str(b.nome, 80) || 'Campanha';
      if (msg.length < 5) return erro('Escreva a mensagem');
      const lista = await segmento(env, neg.id, b.segmento, new URLSearchParams(b.params || {}));
      let pushes = 0;
      if (b.push) for (const c of lista.filter(x => x.app)) pushes += await avisarCliente(env, neg.id, c.telefone, neg.nome, preencher(msg, { nome: c.nome.split(' ')[0], negocio: neg.nome }));
      const r = await run(env, 'INSERT INTO campanhas(negocio_id,nome,segmento,mensagem,total,push_enviados) VALUES(?,?,?,?,?,?)', neg.id, nome, str(b.segmentoNome || b.segmento, 80), msg, lista.length, pushes);
      return json({ id: r.meta.last_row_id, total: lista.length, push: pushes });
    }
    if (m === 'PATCH' && cp[1]) { await run(env, 'UPDATE campanhas SET enviados=enviados+1 WHERE id=? AND negocio_id=?', +cp[1], neg.id); return json({ ok: true }); }
  }
  // ---- IA (teste no painel)
  if (p === '/api/admin/ia/teste' && m === 'POST') { const bl = exigeR('ia'); if (bl) return bl; return json({ resposta: await respostaIA(env, neg, (await corpo(req)).msgs) }); }
  // ---- arquivos e senha
  if (p === '/api/admin/arquivo' && m === 'POST') {
    const b = await corpo(req), mt = String(b.dataUrl || '').match(/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
    if (!mt) return erro('Imagem inválida');
    const bin = Uint8Array.from(atob(mt[2]), c => c.charCodeAt(0)); if (bin.length > 900000) return erro('Imagem muito grande');
    const r = await run(env, 'INSERT INTO arquivos(negocio_id,mime,dados) VALUES(?,?,?)', neg.id, mt[1], bin);
    return json({ url: '/f/' + r.meta.last_row_id });
  }
  if (p === '/api/admin/senha' && m === 'PUT') {
    const b = await corpo(req), u = await one(env, 'SELECT * FROM usuarios WHERE id=?', s.uid);
    if (!igual(await pbkdf2(String(b.atual || ''), u.senha_salt), u.senha_hash)) return erro('Senha atual incorreta', 401);
    if (String(b.nova || '').length < 8) return erro('A nova senha precisa ter pelo menos 8 caracteres');
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await run(env, 'UPDATE usuarios SET senha_salt=?, senha_hash=? WHERE id=?', salt, await pbkdf2(b.nova, salt), u.id);
    return json({ ok: true });
  }
  return erro('Rota não encontrada', 404);
}

async function pontosFid(env, negId, cliId) {
  const ult = await one(env, 'SELECT MAX(dia) d FROM fid_resgates WHERE negocio_id=? AND cliente_id=?', negId, cliId);
  const desde = ult && ult.d ? ult.d : '0000-00-00';
  const r = await one(env, `SELECT COUNT(DISTINCT dia) n FROM (SELECT dia FROM agendamentos WHERE negocio_id=? AND cliente_id=? AND status='atendido' AND dia>? UNION SELECT dia FROM vendas WHERE negocio_id=? AND cliente_id=? AND status='ok' AND dia>?)`, negId, cliId, desde, negId, cliId, desde);
  return r ? r.n : 0;
}
async function segmento(env, negId, tipo, q) {
  const base = `SELECT c.id, c.nome, c.telefone, c.nascimento, MAX(a.dia) ultima, COUNT(a.id) visitas,
    (SELECT COUNT(*) FROM push_subs ps WHERE ps.negocio_id=c.negocio_id AND ps.tipo='cliente' AND ps.telefone=c.telefone) app
    FROM clientes c LEFT JOIN agendamentos a ON a.cliente_id=c.id AND a.status!='cancelado' WHERE c.negocio_id=?`;
  const hoje = agoraBR().dia;
  let r;
  if (tipo === 'sumidos') r = await all(env, base + ' GROUP BY c.id HAVING ultima IS NOT NULL AND ultima<? ORDER BY ultima', negId, addDias(hoje, -int(q.get('dias') || 60, 7, 365)));
  else if (tipo === 'aniversariantes') r = await all(env, base + ` AND substr(c.nascimento,6,2)=? GROUP BY c.id ORDER BY substr(c.nascimento,9,2)`, negId, String(int(q.get('mes') || +hoje.slice(5, 7), 1, 12)).padStart(2, '0'));
  else if (tipo === 'assinantes') r = await all(env, base + ` AND c.id IN (SELECT cliente_id FROM assinaturas WHERE negocio_id=? AND status='ativa') GROUP BY c.id`, negId, negId);
  else if (tipo === 'servico') r = await all(env, base + ` AND c.id IN (SELECT cliente_id FROM agendamentos WHERE negocio_id=? AND servicos LIKE ?) GROUP BY c.id`, negId, negId, '%' + str(q.get('q'), 60) + '%');
  else if (tipo === 'novos') r = await all(env, base + ' GROUP BY c.id HAVING visitas<=1');
  else r = await all(env, base + ' GROUP BY c.id ORDER BY c.nome', negId);
  return r.filter(c => !String(c.telefone).startsWith('sem-'));
}

/* ================================================================== */
const paginaAviso = (t, d, st) => new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title><body style="margin:0;font-family:system-ui,sans-serif;background:#f6f7fb;color:#333;display:grid;place-items:center;min-height:100vh;text-align:center;padding:20px"><div><h2 style="margin:0 0 8px">${t}</h2><p style="color:#777">${d}</p><p style="margin-top:28px;font-size:13px;color:#aaa">Agendamento online por <a href="https://seuapp.net" style="color:#14c3b4">Clube Digital</a></p></div>`, { status: st, headers: { 'content-type': 'text/html; charset=utf-8' } });
async function appGenerico(env, request, tema) {
  const pagina = tema.seg === 'barbearia2' ? '/barbearia2' : '/app';
  const res = await env.ASSETS.fetch(new Request(new URL(pagina, request.url), { headers: request.headers }));
  if (!res.ok) return res;
  const html = (await res.text()).replace('<!--TEMA-->', `<script>window.TEMA=${JSON.stringify(tema).replace(/</g, '\\u003c')}</script>`);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || /^\/f\/\d+$/.test(url.pathname) || url.pathname === '/manifest.webmanifest' || url.pathname === '/admin.webmanifest') {
      if (!env.DB) return erro('Banco não configurado', 500);
      try { return await api(request, env, url, ctx); }
      catch (e) { console.log('erro', e && e.stack || e); return erro('Erro interno. Tente de novo.', 500); }
    }
    const host = hostDe(url, request);
    const dm = url.pathname.match(/^\/demo\/([a-z0-9]+)\/?$/);
    if (dm && temaOk(dm[1])) return appGenerico(env, request, { seg: dm[1], cor: int(url.searchParams.get('cor') || 1, 1, 8), slug: 'demo-' + (LAYOUTS[dm[1]] || dm[1]), demo: true });
    if (url.pathname === '/demo' || url.pathname === '/demo/') return Response.redirect(new URL('/#segmentos', url), 302);
    const pa = url.pathname.match(/^\/a\/([a-z0-9-]+)(\/admin)?\/?$/);
    if (pa) {
      if (pa[2]) return env.ASSETS.fetch(new Request(new URL('/admin', url), request));
      if (env.DB) { try { await init(env); const n = await one(env, 'SELECT * FROM negocios WHERE slug=?', pa[1]); if (n) { const ex = extrasDe(n); if (ex.suspenso || ex.vencido) return new Response('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><body style="font-family:system-ui;display:grid;place-items:center;height:90vh;color:#555;text-align:center"><div><h2>App temporariamente indisponível</h2><p>Fale direto com o estabelecimento.</p></div>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }); const tm = ex.tema || { seg: 'estetica', cor: 1 }; return appGenerico(env, request, { seg: tm.seg, cor: tm.cor || 1, slug: n.slug, demo: false, base: '/a/' + n.slug }); } } catch (e) { } }
      return new Response('Página não encontrada', { status: 404 });
    }
    if (host.endsWith('.' + ROOT)) {
      const sub = host.slice(0, -(ROOT.length + 1));
      if (sub && !AGENCIA.includes(sub) && /^[a-z0-9-]+$/.test(sub)) {
        if (url.pathname === '/admin' || url.pathname === '/admin/') return env.ASSETS.fetch(new Request(new URL('/admin', url), request));
        if (url.pathname === '/' || url.pathname === '') {
          if (APPS_PROPRIOS.includes(sub)) { const res = await env.ASSETS.fetch(new Request(new URL('/' + sub, url), request)); if (res.ok) return res; }
          if (env.DB) { try { await init(env); const n = await one(env, 'SELECT * FROM negocios WHERE slug=?', sub); if (n) { const ex = extrasDe(n); if (ex.suspenso || ex.vencido) return paginaAviso('App temporariamente indisponível', 'Fale direto com o estabelecimento.', 503); const tm = ex.tema || { seg: 'estetica', cor: 1 }; return appGenerico(env, request, { seg: tm.seg, cor: tm.cor, slug: sub, demo: sub.startsWith('demo-') }); } } catch (e) { } }
          return paginaAviso('Endereço não encontrado', 'Confira se o nome do app está certo.', 404);
        }
      }
    }
    if ((url.pathname === '/admin' || url.pathname === '/admin/' || url.pathname === '/entrar') && !url.searchParams.get('n')) return Response.redirect(new URL('/agencia', url), 302);
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) { if (env.DB) { await init(env); ctx.waitUntil(cron(env)); } }
};
