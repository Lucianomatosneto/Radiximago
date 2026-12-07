/**
 * CATALOGO DAS ACOES DA AUDITORIA (01/11/2026 - auditoria do
 * administrador, M3). Todas as acoes de docs/REGISTROS.md, agrupadas por
 * tema, com rotulo em portugues e ingles - a tela nunca mostra o codigo cru.
 * O teste backend/tests/test_auditoria_legivel.py confere que toda acao
 * documentada tem rotulo aqui. Acao desconhecida (registro antigo) vira um
 * texto legivel ("moldura_recortada" -> "Moldura recortada") no grupo "Outras".
 */

export interface AcaoAuditoria {
  valor: string
  pt: string
  en: string
}

export interface GrupoAcoes {
  chave: string
  pt: string
  en: string
  itens: AcaoAuditoria[]
}

const a = (valor: string, pt: string, en: string): AcaoAuditoria => ({ valor, pt, en })

export const GRUPOS_ACOES: GrupoAcoes[] = [
  {
    chave: 'acesso',
    pt: 'Acesso e sessões',
    en: 'Access and sessions',
    itens: [
      a('login', 'Entrada no sistema', 'Sign-in'),
      a('falha_login', 'Entrada recusada (senha errada)', 'Sign-in failed'),
      a('conta_travada_por_tentativas', 'Conta travada por muitas senhas erradas', 'Account locked after too many wrong passwords'),
      a('logout', 'Saída do sistema', 'Sign-out'),
      a('troca_senha', 'Senha trocada', 'Password changed'),
      a('falha_troca_senha', 'Troca de senha recusada', 'Password change failed'),
      a('solicitacao_redefinicao_senha', 'Pedido de redefinição de senha', 'Password reset requested'),
      a('redefinicao_senha', 'Senha redefinida', 'Password reset'),
      a('falha_segundo_fator', 'Código das 2 etapas errado', 'Two-step code failed'),
      a('segundo_fator_ativado', 'Login em 2 etapas ativado', 'Two-step sign-in enabled'),
      a('segundo_fator_desativado', 'Login em 2 etapas desativado', 'Two-step sign-in disabled'),
      a('codigo_recuperacao_usado', 'Código de recuperação usado', 'Recovery code used'),
      a('codigos_recuperacao_regenerados', 'Códigos de recuperação trocados por segurança', 'Recovery codes replaced for security'),
      a('novos_codigos_recuperacao', 'Novos códigos de recuperação', 'New recovery codes'),
      a('segundo_fator_redefinido_pelo_admin', '2 etapas redefinidas pelo administrador', 'Two-step reset by administrator'),
      a('segundo_fator_redefinido_pelo_servidor', '2 etapas redefinidas no servidor', 'Two-step reset on the server'),
      a('encerramento_sessao_pelo_usuario', 'Acesso encerrado pela própria pessoa', 'Session ended by the user'),
      a('encerramento_outras_sessoes', 'Outros acessos encerrados (Meus acessos)', 'Other sessions ended'),
      a('encerramento_sessoes_pelo_admin', 'Acessos encerrados pelo administrador', 'Sessions ended by administrator'),
      a('encerramento_sessoes_de_todos', 'Acessos de todos encerrados', 'Everyone’s sessions ended'),
    ],
  },
  {
    chave: 'cadastro',
    pt: 'Cadastro e pedidos de acesso',
    en: 'Sign-up and access requests',
    itens: [
      a('solicitacao_acesso_registrada', 'Pedido de acesso registrado', 'Access request registered'),
      a('confirmacao_email_solicitacao', 'E-mail do pedido confirmado', 'Request e-mail confirmed'),
      a('falha_confirmacao_email', 'Confirmação de e-mail recusada', 'E-mail confirmation failed'),
      a('aprovacao_solicitacao_acesso', 'Pedido aprovado pelo administrador', 'Request approved by administrator'),
      a('aprovacao_automatica_solicitacao', 'Pedido aprovado automaticamente (estudante)', 'Request approved automatically'),
      a('rejeicao_solicitacao_acesso', 'Pedido rejeitado', 'Request rejected'),
      a('solicitacao_duplicada_descartada', 'Pedido duplicado descartado', 'Duplicate request discarded'),
    ],
  },
  {
    chave: 'usuarios',
    pt: 'Usuários',
    en: 'Users',
    itens: [
      a('criacao_usuario', 'Usuário criado', 'User created'),
      a('edicao_usuario', 'Usuário editado', 'User edited'),
      a('bloqueio_usuario', 'Usuário bloqueado', 'User blocked'),
      a('desbloqueio_usuario', 'Usuário reativado', 'User reactivated'),
      a('exclusao_usuario', 'Usuário excluído', 'User deleted'),
      a('atualizacao_foto_perfil', 'Foto de perfil trocada', 'Profile photo changed'),
      a('remocao_foto_perfil', 'Foto de perfil removida', 'Profile photo removed'),
    ],
  },
  {
    chave: 'seguranca',
    pt: 'Segurança e erros',
    en: 'Security and errors',
    itens: [
      a('acesso_negado', 'Acesso negado (sem permissão)', 'Access denied'),
      a('origem_recusada', 'Pedido de outro site recusado', 'Foreign origin refused'),
      a('limite_excedido', 'Limite de pedidos excedido', 'Rate limit exceeded'),
      a('entrada_recusada', 'Dado inválido recusado', 'Invalid input refused'),
      a('erro_inesperado', 'Erro inesperado do servidor', 'Unexpected server error'),
      a('verificacao_integridade_auditoria', 'Verificação da integridade da auditoria', 'Audit integrity check'),
      a('acesso_imagem_negado', 'Acesso a imagem negado', 'Image access denied'),
    ],
  },
  {
    chave: 'imagens',
    pt: 'Imagens',
    en: 'Images',
    itens: [
      a('upload_imagem', 'Imagem DICOM enviada', 'DICOM image uploaded'),
      a('foto_convertida_dicom', 'Foto convertida em DICOM', 'Photo converted to DICOM'),
      a('aviso_envio_ciente', 'Ciente do aviso de envio (sem finalidade diagnóstica)', 'Acknowledged the upload notice (not for diagnosis)'),
      a('foto_janela_aberta', 'Envio de foto aberto (janela de 5 min)', 'Photo upload window opened'),
      a('foto_recebida', 'Foto recebida pelo celular', 'Photo received from phone'),
      a('foto_enviada_analise', 'Foto enviada para análise', 'Photo sent for review'),
      a('foto_recusada', 'Foto recusada', 'Photo rejected'),
      a('termos_uso_aceitos', 'Termos de Uso e Privacidade aceitos', 'Terms of Use and Privacy accepted'),
      a('termos_uso_recusados', 'Termos de Uso recusados (não entrou)', 'Terms of Use refused (no access)'),
      a('termo_ciencia_aceito', 'Termo de ciência aceito', 'Acknowledgement accepted'),
      a('termo_ciencia_recusado', 'Termo de ciência recusado (não entrou)', 'Acknowledgement refused (no access)'),
      a('imagem_enviada_analise', 'Imagem enviada para análise', 'Image sent for review'),
      a('imagem_analise_para_fila', 'Imagem analisada colocada na fila de curadoria', 'Reviewed image sent to curation queue'),
      a('imagem_analise_devolvida', 'Imagem analisada devolvida com recado', 'Reviewed image returned with a note'),
      a('imagem_pessoal_retirada', 'Imagem pessoal retirada pelo dono', 'Personal image removed by owner'),
      a('dados_paciente_informados', 'Dados do paciente e termo informados (cifrados)', 'Patient data and consent form provided (encrypted)'),
      a('dados_paciente_lidos', 'Dados do paciente lidos', 'Patient data read'),
      a('termo_paciente_lido', 'Termo de autorização do paciente lido', 'Patient consent form read'),
      a('dados_paciente_anonimizados', 'Dados do paciente apagados (anonimização)', 'Patient data deleted (anonymization)'),
      a('imagem_enviada_pessoas', 'Imagem enviada a pessoas ou grupos', 'Image sent to people or groups'),
      a('grupo_envio_criado', 'Grupo de envio criado', 'Sending group created'),
      a('grupo_envio_editado', 'Grupo de envio alterado', 'Sending group changed'),
      a('grupo_envio_apagado', 'Grupo de envio apagado', 'Sending group deleted'),
      a('grupo_convite_enviado', 'Convite para grupo enviado', 'Group invitation sent'),
      a('grupo_link_criado', 'Link de convite do grupo gerado', 'Group invitation link created'),
      a('grupo_link_cancelado', 'Link de convite do grupo cancelado', 'Group invitation link cancelled'),
      a('grupo_entrada_por_link', 'Entrou no grupo pelo link de convite', 'Joined group through invitation link'),
      a('grupo_convite_cancelado', 'Convite para grupo cancelado pelo dono', 'Group invitation cancelled by owner'),
      a('grupo_convite_aceito', 'Convite para grupo aceito', 'Group invitation accepted'),
      a('grupo_convite_recusado', 'Convite para grupo recusado', 'Group invitation declined'),
      a('grupo_pedido_enviado', 'Pedido para entrar em grupo', 'Request to join group'),
      a('grupo_pedido_cancelado', 'Pedido para entrar em grupo cancelado', 'Request to join group withdrawn'),
      a('grupo_pedido_autorizado', 'Pedido para entrar em grupo autorizado', 'Request to join group approved'),
      a('grupo_pedido_recusado', 'Pedido para entrar em grupo recusado', 'Request to join group declined'),
      a('grupo_participante_retirado', 'Participante retirado do grupo pelo dono', 'Participant removed from group by owner'),
      a('grupo_participante_saiu', 'Participante saiu do grupo', 'Participant left the group'),
      a('grupo_imagem_enviada', 'Imagem enviada ao grupo (modo aula)', 'Image sent to the group (class mode)'),
      a('grupo_imagem_retirada', 'Imagem retirada do grupo', 'Image removed from the group'),
      a('grupo_comentarios_ligados', 'Comentários abertos numa imagem do grupo', 'Comments opened on a group image'),
      a('grupo_comentarios_desligados', 'Comentários fechados numa imagem do grupo', 'Comments closed on a group image'),
      a('grupo_comentario_enviado', 'Comentário numa imagem do grupo', 'Comment on a group image'),
      a('grupo_comentario_respondido', 'Dono do grupo respondeu um comentário', 'Group owner replied to a comment'),
      a('grupo_comentario_apagado', 'Participante apagou o próprio comentário', 'Participant deleted their own comment'),
      a('sugestao_professor_enviada', 'Professor enviou a ficha ao curador', 'Professor sent the record to the curator'),
      a('sugestao_professor_guardada', 'Professor guardou a imagem marcada em Minhas imagens', 'Professor kept the marked image in My images'),
      a('ficha_assumida', 'Administrador assumiu ficha em andamento de outro curador', 'Administrator took over another curator\'s record in progress'),
      a('aparelho_cadastrado', 'Aparelho da rede cadastrado', 'Network device registered'),
      a('aparelho_alterado', 'Aparelho da rede alterado', 'Network device changed'),
      a('aparelho_liberado', 'Aparelho da rede liberado', 'Network device allowed'),
      a('aparelho_bloqueado', 'Aparelho da rede bloqueado', 'Network device blocked'),
      a('aparelho_testado', 'Teste de conexão com aparelho', 'Network device connection test'),
      a('prancha_enviada_link', 'Prancha enviada a outra pessoa (link)', 'Plate sent to another person (link)'),
      a('prancha_recebida_aberta', 'Prancha recebida aberta', 'Received plate opened'),
      a('anexo_curadoria_adicionado', 'Anexo acrescentado à curadoria', 'Attachment added to curation'),
      a('anexo_curadoria_removido', 'Anexo removido da curadoria', 'Attachment removed from curation'),
      a('upload_sem_preambulo_dicom', 'DICOM sem cabeçalho padrão aceito', 'DICOM without preamble accepted'),
      a('importacao_orthanc', 'Importação do Orthanc', 'Orthanc import'),
      a('anonimizacao_automatica', 'Anonimização automática', 'Automatic anonymization'),
      a('imagem_girada', 'Imagem girada', 'Image rotated'),
      a('triagem_modalidade', 'Triagem da modalidade', 'Modality triage'),
      a('reconstrucao_panoramica', 'Reconstrução panorâmica da tomografia', 'Panoramic reconstruction from CT'),
      a('consentimento_pesquisa_aceito', 'Aceitou o TCLE da pesquisa (modo desafio)', 'Accepted the research consent form (challenge mode)'),
      a('consentimento_pesquisa_revogado', 'Revogou o consentimento da pesquisa', 'Withdrew the research consent'),
      a('cadastro_instituicao_registrado', 'Cadastro de instituição registrado (aguarda o e-mail)', 'Institution sign-up registered (awaiting e-mail)'),
      a('confirmacao_cadastro_instituicao', 'Cadastro de instituição confirmado por e-mail', 'Institution sign-up confirmed by e-mail'),
      a('falha_confirmacao_cadastro_instituicao', 'Senha errada ao confirmar o cadastro da instituição', 'Wrong password when confirming the institution sign-up'),
      a('aprovacao_instituicao', 'Instituição aprovada', 'Institution approved'),
      a('recusa_instituicao', 'Instituição recusada', 'Institution rejected'),
      a('edicao_instituicao', 'Instituição editada', 'Institution edited'),
      a('suspensao_instituicao', 'Instituição suspensa', 'Institution suspended'),
      a('reativacao_instituicao', 'Instituição reativada', 'Institution reactivated'),
      a('vinculo_nomes_instituicao', 'Nomes antigos ligados a uma instituição', 'Old names linked to an institution'),
      a('indicacao_administrador_instituicao', '2º administrador da instituição indicado', 'Second institution administrator nominated'),
      a('aprovacao_administrador_instituicao', 'Indicação de administrador da instituição aprovada', 'Institution administrator nomination approved'),
      a('recusa_administrador_instituicao', 'Indicação de administrador da instituição recusada', 'Institution administrator nomination rejected'),
      a('consulta_resultados_desafio', 'Consultou os resultados do modo desafio (pseudonimizados)', 'Viewed the challenge mode results (pseudonymized)'),
      a('exportacao_marcacoes_tc', 'Exportação das marcações da tomografia (JSON)', 'Export of CT marks (JSON)'),
      a('reconstrucao_mpr', 'Reconstrução multiplanar (MPR) salva no estudo', 'Multiplanar reconstruction (MPR) saved in the study'),
      a('reconstrucao_obliqua', 'Série por angulação gerada na Estação de trabalho', 'Angled series generated in the Workstation'),
      a('pasta_reformatacao', 'Reformatação salva na pasta pessoal', 'Reformat saved to personal folder'),
      a('pasta_rotacao3d', 'Aquisição em rotação do 3D salva na pasta pessoal', '3D rotation capture saved to personal folder'),
      a('pasta_panoramica', 'Panorâmica (a partir do volume) salva na pasta pessoal', 'Panoramic (from the volume) saved to personal folder'),
      a('pasta_item_baixado', 'Item da pasta pessoal baixado (ZIP)', 'Personal folder item downloaded (ZIP)'),
      a('pasta_prancha_cortes', 'Prancha de cortes baixada (PDF)', 'Slice sheet downloaded (PDF)'),
      a('pasta_itens_vencidos', 'Itens da pasta pessoal apagados pelo prazo de guarda (1 ano)', 'Personal folder items deleted by retention period (1 year)'),
      a('pasta_item_apagado', 'Item da pasta pessoal apagado', 'Personal folder item deleted'),
      a('momento_registrado', 'Melhor momento registrado na Estação', 'Best moment recorded in the Workstation'),
      a('momento_apagado', 'Melhor momento apagado', 'Best moment deleted'),
      a('aula_criada', 'Aula guiada da tomografia criada', 'CT guided lesson created'),
      a('aula_editada', 'Aula guiada da tomografia editada', 'CT guided lesson edited'),
      a('aula_compartilhada', 'Aula guiada compartilhada com grupos', 'Guided lesson shared with groups'),
      a('aula_apagada', 'Aula guiada da tomografia apagada', 'CT guided lesson deleted'),
      a('convite_criado', 'Convite de cadastro gerado (7 dias)', 'Sign-up invitation created (7 days)'),
      a('convite_aceito', 'Convite de cadastro aceito', 'Sign-up invitation accepted'),
      a('convite_compartilhado', 'Imagens do convite compartilhadas (autorizado por quem convidou)', 'Invitation images shared (authorized by the inviter)'),
      a('convite_revogado', 'Convite de cadastro revogado', 'Sign-up invitation revoked'),
      a('marcacao_canal_mandibular', 'Canal mandibular marcado na reconstrução', 'Mandibular canal marked on the reconstruction'),
      a('calibracao_medidas', 'Escala das medidas calibrada pelo curador', 'Measurement scale calibrated by the curator'),
      a('calibracao_medidas_desfeita', 'Calibração das medidas desfeita', 'Measurement calibration undone'),
      a('moldura_recortada', 'Moldura branca recortada', 'White frame cropped'),
      a('curadorias_zeradas', 'Curadorias zeradas (roteiro)', 'Curations reset (script)'),
      a('prancha_gerada', 'Prancha gerada', 'Study sheet generated'),
    ],
  },
  {
    chave: 'curadoria',
    pt: 'Curadoria',
    en: 'Curation',
    itens: [
      a('criacao', 'Ficha de curadoria criada', 'Curation record created'),
      a('edicao_curadoria', 'Ficha de curadoria editada', 'Curation record edited'),
      a('preenchimento_por_voz', 'Ficha preenchida por voz', 'Record filled by voice'),
      a('aprovacao', 'Ficha aprovada', 'Record approved'),
      a('descarte', 'Ficha descartada', 'Record discarded'),
      a('curadoria_reaberta', 'Ficha reaberta para editar', 'Record reopened for editing'),
      a('arquivamento', 'Ficha arquivada (saiu de circulação)', 'Record archived (out of circulation)'),
      a('desarquivamento', 'Ficha desarquivada (voltou a circular)', 'Record unarchived (back in circulation)'),
      a('solicitacao_segunda_opiniao', 'Segunda opinião pedida', 'Second opinion requested'),
      a('resposta_segunda_opiniao', 'Segunda opinião respondida', 'Second opinion answered'),
      a('aprovacao_pos_segunda_opiniao', 'Aprovada após segunda opinião', 'Approved after second opinion'),
      a('descarte_pos_segunda_opiniao', 'Descartada após segunda opinião', 'Discarded after second opinion'),
      a('anotacao_segunda_opiniao_incorporada', 'Anotação da segunda opinião incorporada', 'Second-opinion note incorporated'),
      a('anotacao_segunda_opiniao_dispensada', 'Anotação da segunda opinião dispensada', 'Second-opinion note dismissed'),
      a('criacao_achado', 'Achado criado', 'Finding created'),
      a('edicao_achado', 'Achado editado', 'Finding edited'),
      a('exclusao_achado', 'Achado excluído', 'Finding deleted'),
      a('criacao_erro_tecnico', 'Erro técnico registrado', 'Technical error recorded'),
      a('edicao_erro_tecnico', 'Erro técnico editado', 'Technical error edited'),
      a('exclusao_erro_tecnico', 'Erro técnico excluído', 'Technical error deleted'),
      a('segmentacao_criada', 'Estrutura pintada (segmentação)', 'Segmentation created'),
      a('segmentacao_alterada', 'Segmentação alterada', 'Segmentation changed'),
      a('segmentacao_apagada', 'Segmentação apagada', 'Segmentation deleted'),
      a('transcricao_voz', 'Fala transcrita (voz)', 'Speech transcribed'),
      a('voz_frase_aprendida', 'Frase de voz aprendida', 'Voice phrase learned'),
      a('voz_frase_esquecida', 'Frase de voz esquecida', 'Voice phrase forgotten'),
    ],
  },
  {
    chave: 'vocabulario',
    pt: 'Vocabulário e macros',
    en: 'Vocabulary and macros',
    itens: [
      a('vocabulario_termo_criado', 'Termo do vocabulário criado', 'Vocabulary term created'),
      a('vocabulario_termo_editado', 'Termo do vocabulário editado', 'Vocabulary term edited'),
      a('vocabulario_sinonimo_criado', 'Sinônimo criado', 'Synonym created'),
      a('vocabulario_sinonimo_removido', 'Sinônimo removido', 'Synonym removed'),
      a('vocabulario_fichas_vinculadas', 'Termos ligados à ficha', 'Terms linked to record'),
      a('vocabulario_ficha_desvinculada', 'Termo desligado da ficha', 'Term unlinked from record'),
      a('vocabulario_carga_vtri', 'Carga do vocabulário VTRI', 'VTRI vocabulary load'),
      a('terminologia_importacao', 'Importação de terminologia (DeCS)', 'Terminology import (DeCS)'),
      a('terminologia_edicao_ativada', 'Edição de terminologia ativada', 'Terminology edition activated'),
      a('vocabulario_ligacao_decs', 'Vocabulário ligado ao DeCS', 'Vocabulary linked to DeCS'),
      a('vocabulario_ligacao_decidida', 'Ligação ao DeCS conferida', 'DeCS link reviewed'),
      a('vocabulario_rotulo_conferido', 'Nome em outro idioma conferido', 'Translated label reviewed'),
      a('macro_criada', 'Macro criada', 'Macro created'),
      a('macro_editada', 'Macro editada', 'Macro edited'),
      a('macro_desativada', 'Macro desativada', 'Macro deactivated'),
    ],
  },
  {
    chave: 'manutencao',
    pt: 'Manutenção',
    en: 'Maintenance',
    itens: [
      a('limpeza_dados_demo', 'Dados de demonstração removidos', 'Demo data removed'),
    ],
  },
  {
    chave: 'email',
    pt: 'Compartilhamento e e-mail',
    en: 'Sharing and e-mail',
    itens: [
      a('compartilhamento_imagem', 'Imagem compartilhada', 'Image shared'),
      a('resposta_compartilhamento', 'Resposta a compartilhamento', 'Share answered'),
      a('compartilhamento_desfeito', 'Compartilhamento desfeito', 'Share removed'),
      a('prancha_enviada_email', 'Prancha enviada por e-mail', 'Study sheet e-mailed'),
      a('falha_envio_email', 'E-mail não enviado (falha)', 'E-mail not sent (failure)'),
    ],
  },
  {
    chave: 'sugestoes',
    pt: 'Sugestões de melhoria',
    en: 'Improvement suggestions',
    itens: [
      a('sugestao_enviada', 'Sugestão enviada', 'Suggestion sent'),
      a('sugestao_assumida', 'Curador assumiu a sugestão do professor', 'Curator took over the professor suggestion'),
      a('envio_ao_curador', 'Professor enviou a ficha ao curador (histórico)', 'Professor sent the record to the curator (history)'),
      a('sugestao_andamento_alterado', 'Andamento da sugestão alterado', 'Suggestion status changed'),
    ],
  },
]

const POR_VALOR = new Map(GRUPOS_ACOES.flatMap((g) => g.itens.map((i) => [i.valor, i] as const)))

/** "moldura_recortada" -> "Moldura recortada" (nunca o codigo cru) */
export function textoLegivel(valor: string): string {
  const t = valor.replace(/_/g, ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : '—'
}

/** nome do grupo de acoes no idioma da tela (espanhol: acoesAuditoriaEs.ts) */
export function rotuloGrupo(grupo: GrupoAcoes, idioma: string): string {
  if (idioma === 'es') return GRUPOS_ES[grupo.chave] ?? grupo.pt
  if (idioma === 'fr') return GRUPOS_FR[grupo.chave] ?? grupo.pt
  return idioma === 'en' ? grupo.en : grupo.pt
}

/** nome da acao (item da lista de filtro) no idioma da tela */
export function rotuloItem(item: AcaoAuditoria, idioma: string): string {
  if (idioma === 'es') return ACOES_ES[item.valor] ?? item.pt
  if (idioma === 'fr') return ACOES_FR[item.valor] ?? item.pt
  return idioma === 'en' ? item.en : item.pt
}

export function rotuloAcao(valor: string, idioma: string, detalhes?: string | null): string {
  // reativacoes antigas (antes de 01/11/2026) eram gravadas como bloqueio
  if (valor === 'bloqueio_usuario' && (detalhes ?? '').includes('desbloqueado')) valor = 'desbloqueio_usuario'
  const item = POR_VALOR.get(valor)
  if (!item) return textoLegivel(valor)
  return rotuloItem(item, idioma)
}

export const conhecida = (valor: string) => POR_VALOR.has(valor)

/** coluna "Sobre o quê": nome padronizado da entidade */
const ENTIDADES: Record<string, [string, string]> = {
  user: ['Usuário', 'User'],
  curation: ['Ficha', 'Record'],
  orthanc_reference: ['Imagem', 'Image'],
  access_request: ['Pedido de acesso', 'Access request'],
  grupo_envio: ['Grupo de envio', 'Sending group'],
  pedido: ['Pedido ao servidor', 'Server request'],
  audit_log: ['Auditoria', 'Audit log'],
  achado: ['Achado', 'Finding'],
  erro_tecnico: ['Erro técnico', 'Technical error'],
  termo_vocabulario: ['Termo do vocabulário', 'Vocabulary term'],
  macro: ['Macro', 'Macro'],
  sugestao: ['Sugestão', 'Suggestion'],
  compartilhamento: ['Compartilhamento', 'Share'],
  sessao: ['Sessão', 'Session'],
  segmentacao: ['Segmentação', 'Segmentation'],
  voz: ['Voz', 'Voice'],
  imagem: ['Imagem', 'Image'],
}

const SINAL_NUMERO: Record<string, string> = { es: 'n.º', fr: 'n°' }

function nomeEntidade(entidade: string, par: [string, string], idioma: string): string {
  if (idioma === 'en') return par[1]
  if (idioma === 'es') return ENTIDADES_ES[entidade] ?? par[0]
  if (idioma === 'fr') return ENTIDADES_FR[entidade] ?? par[0]
  return par[0]
}

export function rotuloEntidade(entidade: string | null, id: number | null, idioma: string): string {
  if (!entidade) return '—'
  const par = ENTIDADES[entidade]
  const nome = par ? nomeEntidade(entidade, par, idioma) : textoLegivel(entidade)
  return id !== null && id !== undefined ? `${nome} ${SINAL_NUMERO[idioma] ?? 'nº'} ${id}` : nome
}

/** Detalhes para MOSTRAR: tira a parte de busca (?...) de enderecos tecnicos
 * gravados antes de 01/11/2026 (podiam levar o identificador DICOM do
 * paciente, 00100020). O registro guardado nao muda. */
// registros ANTIGOS gravados sem acento (a auditoria e selada: nao se
// reescreve o banco, so a forma de mostrar) - reteste de 01/11/2026
const SEM_ACENTO: [RegExp, string][] = [[/\bnao cadastrado\b/g, 'não cadastrado']]

const ESPACO = /^\s$/ // um caractere so

/**
 * Esconde o que vem depois do "?" em caminhos de endereco ("/pesquisa?texto=x"
 * vira "/pesquisa (parâmetros de busca ocultos)"). Antes era a regex
 * /(\/[^\s?]*)\?[^\s]*\/g, lenta em textos longos com muitas barras e sem "?"
 * (SonarCloud S8786); agora o texto e lido uma vez so, com o mesmo resultado.
 */
export function ocultarParametrosDeBusca(texto: string): string {
  let saida = ''
  let i = 0
  while (i < texto.length) {
    if (texto[i] !== '/') {
      saida += texto[i++]
      continue
    }
    let k = i + 1
    while (k < texto.length && texto[k] !== '?' && !ESPACO.test(texto[k])) k++
    saida += texto.slice(i, k)
    if (texto[k] === '?') {
      saida += ' (parâmetros de busca ocultos)'
      k++
      while (k < texto.length && !ESPACO.test(texto[k])) k++
    }
    i = k
  }
  return saida
}

export function detalhesLegiveis(texto: string | null | undefined): string {
  if (!texto) return ''
  let legivel = ocultarParametrosDeBusca(texto)
  for (const [errado, certo] of SEM_ACENTO) legivel = legivel.replace(errado, certo)
  return legivel
}

/** M6 (01/11/2026): endereco de rede legivel. Os internos do Docker
 * (172.16-31.x, 10.x, 192.168.x, 127.x) significam "este computador / a
 * rede interna": no computador de desenvolvimento o Docker nao repassa o
 * endereco real. No servidor e no tunel o endereco real e gravado. */
const REDE_INTERNA: Record<string, string> = {
  en: 'internal Docker network – local access',
  es: 'red interna de Docker – acceso local',
  fr: 'réseau interne Docker – accès local',
}

export function ipLegivel(ip: string | null | undefined, idioma: string): string {
  if (!ip) return '—'
  const interno = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
  if (!interno) return ip
  const rede = REDE_INTERNA[idioma] ?? 'rede interna do Docker – acesso local'
  return `${ip} (${rede})`
}

/**
 * ESPANHOL (05/12/2026, Documento Mestre Parte 9): mesmas chaves das acoes,
 * grupos e entidades acima. Acao sem traducao aqui aparece em portugues
 * (rotuloAcao). Ao criar uma acao nova, acrescente aqui tambem. (Neste mesmo
 * arquivo, sem import: o teste do servidor roda este arquivo direto no Node.)
 */
export const GRUPOS_ES: Record<string, string> = {
  acesso: 'Acceso y sesiones',
  cadastro: 'Registro y solicitudes de acceso',
  usuarios: 'Usuarios',
  seguranca: 'Seguridad y errores',
  imagens: 'Imágenes',
  curadoria: 'Curaduría',
  vocabulario: 'Vocabulario y macros',
  manutencao: 'Mantenimiento',
  email: 'Compartir y correo',
  sugestoes: 'Sugerencias de mejora',
}

export const ENTIDADES_ES: Record<string, string> = {
  user: 'Usuario',
  curation: 'Ficha',
  orthanc_reference: 'Imagen',
  access_request: 'Solicitud de acceso',
  grupo_envio: 'Grupo de envío',
  pedido: 'Solicitud al servidor',
  audit_log: 'Auditoría',
  achado: 'Hallazgo',
  erro_tecnico: 'Error técnico',
  termo_vocabulario: 'Término del vocabulario',
  macro: 'Macro',
  sugestao: 'Sugerencia',
  compartilhamento: 'Compartir',
  sessao: 'Sesión',
  segmentacao: 'Segmentación',
  voz: 'Voz',
  imagem: 'Imagen',
}

export const ACOES_ES: Record<string, string> = {
  login: 'Inicio de sesión',
  falha_login: 'Inicio de sesión rechazado (contraseña incorrecta)',
  conta_travada_por_tentativas: 'Cuenta bloqueada por muchas contraseñas incorrectas',
  logout: 'Cierre de sesión',
  troca_senha: 'Contraseña cambiada',
  falha_troca_senha: 'Cambio de contraseña rechazado',
  solicitacao_redefinicao_senha: 'Solicitud de restablecimiento de contraseña',
  redefinicao_senha: 'Contraseña restablecida',
  falha_segundo_fator: 'Código de los 2 pasos incorrecto',
  segundo_fator_ativado: 'Inicio de sesión en 2 pasos activado',
  segundo_fator_desativado: 'Inicio de sesión en 2 pasos desactivado',
  codigo_recuperacao_usado: 'Código de recuperación usado',
  codigos_recuperacao_regenerados: 'Códigos de recuperación cambiados por seguridad',
  novos_codigos_recuperacao: 'Nuevos códigos de recuperación',
  segundo_fator_redefinido_pelo_admin: '2 pasos restablecidos por el administrador',
  segundo_fator_redefinido_pelo_servidor: '2 pasos restablecidos en el servidor',
  encerramento_sessao_pelo_usuario: 'Acceso cerrado por la propia persona',
  encerramento_outras_sessoes: 'Otros accesos cerrados (Mis accesos)',
  encerramento_sessoes_pelo_admin: 'Accesos cerrados por el administrador',
  encerramento_sessoes_de_todos: 'Accesos de todos cerrados',
  solicitacao_acesso_registrada: 'Solicitud de acceso registrada',
  confirmacao_email_solicitacao: 'Correo de la solicitud confirmado',
  falha_confirmacao_email: 'Confirmación de correo rechazada',
  aprovacao_solicitacao_acesso: 'Solicitud aprobada por el administrador',
  aprovacao_automatica_solicitacao: 'Solicitud aprobada automáticamente (estudiante)',
  rejeicao_solicitacao_acesso: 'Solicitud rechazada',
  solicitacao_duplicada_descartada: 'Solicitud duplicada descartada',
  criacao_usuario: 'Usuario creado',
  edicao_usuario: 'Usuario editado',
  bloqueio_usuario: 'Usuario bloqueado',
  desbloqueio_usuario: 'Usuario reactivado',
  exclusao_usuario: 'Usuario eliminado',
  atualizacao_foto_perfil: 'Foto de perfil cambiada',
  remocao_foto_perfil: 'Foto de perfil quitada',
  acesso_negado: 'Acceso denegado (sin permiso)',
  origem_recusada: 'Solicitud de otro sitio rechazada',
  limite_excedido: 'Límite de solicitudes excedido',
  entrada_recusada: 'Dato inválido rechazado',
  erro_inesperado: 'Error inesperado del servidor',
  verificacao_integridade_auditoria: 'Verificación de la integridad de la auditoría',
  acesso_imagem_negado: 'Acceso a imagen denegado',
  upload_imagem: 'Imagen DICOM enviada',
  foto_convertida_dicom: 'Foto convertida en DICOM',
  aviso_envio_ciente: 'Aceptó el aviso de envío (sin finalidad diagnóstica)',
  foto_janela_aberta: 'Envío de foto abierto (ventana de 5 min)',
  foto_recebida: 'Foto recibida desde el celular',
  foto_enviada_analise: 'Foto enviada para análisis',
  foto_recusada: 'Foto rechazada',
  termos_uso_aceitos: 'Términos de Uso y Privacidad aceptados',
  termos_uso_recusados: 'Términos de Uso rechazados (no entró)',
  termo_ciencia_aceito: 'Término de conocimiento aceptado',
  termo_ciencia_recusado: 'Término de conocimiento rechazado (no entró)',
  imagem_enviada_analise: 'Imagen enviada para análisis',
  imagem_analise_para_fila: 'Imagen analizada puesta en la cola de curaduría',
  imagem_analise_devolvida: 'Imagen analizada devuelta con mensaje',
  imagem_pessoal_retirada: 'Imagen personal retirada por el dueño',
  dados_paciente_informados: 'Datos del paciente y término informados (cifrados)',
  dados_paciente_lidos: 'Datos del paciente leídos',
  termo_paciente_lido: 'Término de autorización del paciente leído',
  dados_paciente_anonimizados: 'Datos del paciente borrados (anonimización)',
  imagem_enviada_pessoas: 'Imagen enviada a personas o grupos',
  grupo_envio_criado: 'Grupo de envío creado',
  grupo_envio_editado: 'Grupo de envío modificado',
  grupo_envio_apagado: 'Grupo de envío borrado',
  grupo_convite_enviado: 'Invitación al grupo enviada',
  grupo_link_criado: 'Enlace de invitación del grupo generado',
  grupo_link_cancelado: 'Enlace de invitación del grupo cancelado',
  grupo_entrada_por_link: 'Entró en el grupo por el enlace de invitación',
  grupo_convite_cancelado: 'Invitación al grupo cancelada por el dueño',
  grupo_convite_aceito: 'Invitación al grupo aceptada',
  grupo_convite_recusado: 'Invitación al grupo rechazada',
  grupo_pedido_enviado: 'Solicitud para entrar en un grupo',
  grupo_pedido_cancelado: 'Solicitud para entrar en un grupo cancelada',
  grupo_pedido_autorizado: 'Solicitud para entrar en un grupo autorizada',
  grupo_pedido_recusado: 'Solicitud para entrar en un grupo rechazada',
  grupo_participante_retirado: 'Participante quitado del grupo por el dueño',
  grupo_participante_saiu: 'Participante salió del grupo',
  grupo_imagem_enviada: 'Imagen enviada al grupo (modo clase)',
  grupo_imagem_retirada: 'Imagen retirada del grupo',
  grupo_comentarios_ligados: 'Comentarios abiertos en una imagen del grupo',
  grupo_comentarios_desligados: 'Comentarios cerrados en una imagen del grupo',
  grupo_comentario_enviado: 'Comentario en una imagen del grupo',
  grupo_comentario_respondido: 'El dueño del grupo respondió un comentario',
  grupo_comentario_apagado: 'Participante borró su propio comentario',
  sugestao_professor_enviada: 'Profesor envió la ficha al curador',
  sugestao_professor_guardada: 'Profesor guardó la imagen marcada en Mis imágenes',
  ficha_assumida: 'Administrador asumió una ficha en curso de otro curador',
  aparelho_cadastrado: 'Equipo de la red registrado',
  aparelho_alterado: 'Equipo de la red modificado',
  aparelho_liberado: 'Equipo de la red habilitado',
  aparelho_bloqueado: 'Equipo de la red bloqueado',
  aparelho_testado: 'Prueba de conexión con el equipo',
  prancha_enviada_link: 'Lámina enviada a otra persona (enlace)',
  prancha_recebida_aberta: 'Lámina recibida abierta',
  anexo_curadoria_adicionado: 'Anexo agregado a la curaduría',
  anexo_curadoria_removido: 'Anexo quitado de la curaduría',
  upload_sem_preambulo_dicom: 'DICOM sin encabezado estándar aceptado',
  importacao_orthanc: 'Importación desde Orthanc',
  anonimizacao_automatica: 'Anonimización automática',
  imagem_girada: 'Imagen girada',
  triagem_modalidade: 'Clasificación de la modalidad',
  reconstrucao_panoramica: 'Reconstrucción panorámica de la tomografía',
  consentimento_pesquisa_aceito: 'Aceptó el consentimiento de la investigación (modo desafío)',
  consentimento_pesquisa_revogado: 'Revocó el consentimiento de la investigación',
  cadastro_instituicao_registrado: 'Registro de institución registrado (espera el correo)',
  confirmacao_cadastro_instituicao: 'Registro de institución confirmado por correo',
  falha_confirmacao_cadastro_instituicao: 'Contraseña incorrecta al confirmar el registro de la institución',
  aprovacao_instituicao: 'Institución aprobada',
  recusa_instituicao: 'Institución rechazada',
  edicao_instituicao: 'Institución editada',
  suspensao_instituicao: 'Institución suspendida',
  reativacao_instituicao: 'Institución reactivada',
  vinculo_nomes_instituicao: 'Nombres antiguos vinculados a una institución',
  indicacao_administrador_instituicao: '2.º administrador de la institución indicado',
  aprovacao_administrador_instituicao: 'Indicación de administrador de la institución aprobada',
  recusa_administrador_instituicao: 'Indicación de administrador de la institución rechazada',
  consulta_resultados_desafio: 'Consultó los resultados del modo desafío (seudonimizados)',
  exportacao_marcacoes_tc: 'Exportación de las marcaciones de la tomografía (JSON)',
  reconstrucao_mpr: 'Reconstrucción multiplanar (MPR) guardada en el estudio',
  reconstrucao_obliqua: 'Serie por angulación generada en la Estación de trabajo',
  pasta_reformatacao: 'Reformateo guardado en la carpeta personal',
  pasta_rotacao3d: 'Adquisición en rotación del 3D guardada en la carpeta personal',
  pasta_panoramica: 'Panorámica (a partir del volumen) guardada en la carpeta personal',
  pasta_item_baixado: 'Ítem de la carpeta personal descargado (ZIP)',
  pasta_prancha_cortes: 'Lámina de cortes descargada (PDF)',
  pasta_itens_vencidos: 'Ítems de la carpeta personal borrados por el plazo de conservación (1 año)',
  pasta_item_apagado: 'Ítem de la carpeta personal borrado',
  momento_registrado: 'Mejor momento registrado en la Estación',
  momento_apagado: 'Mejor momento borrado',
  aula_criada: 'Clase guiada de la tomografía creada',
  aula_editada: 'Clase guiada de la tomografía editada',
  aula_compartilhada: 'Clase guiada compartida con grupos',
  aula_apagada: 'Clase guiada de la tomografía borrada',
  convite_criado: 'Invitación de registro generada (7 días)',
  convite_aceito: 'Invitación de registro aceptada',
  convite_compartilhado: 'Imágenes de la invitación compartidas (autorizado por quien invitó)',
  convite_revogado: 'Invitación de registro revocada',
  marcacao_canal_mandibular: 'Conducto mandibular marcado en la reconstrucción',
  calibracao_medidas: 'Escala de las medidas calibrada por el curador',
  calibracao_medidas_desfeita: 'Calibración de las medidas deshecha',
  moldura_recortada: 'Marco blanco recortado',
  curadorias_zeradas: 'Curadurías reiniciadas (guion)',
  prancha_gerada: 'Lámina generada',
  criacao: 'Ficha de curaduría creada',
  edicao_curadoria: 'Ficha de curaduría editada',
  preenchimento_por_voz: 'Ficha completada por voz',
  aprovacao: 'Ficha aprobada',
  descarte: 'Ficha descartada',
  curadoria_reaberta: 'Ficha reabierta para editar',
  arquivamento: 'Ficha archivada (salió de circulación)',
  desarquivamento: 'Ficha desarchivada (volvió a circular)',
  solicitacao_segunda_opiniao: 'Segunda opinión solicitada',
  resposta_segunda_opiniao: 'Segunda opinión respondida',
  aprovacao_pos_segunda_opiniao: 'Aprobada tras segunda opinión',
  descarte_pos_segunda_opiniao: 'Descartada tras segunda opinión',
  anotacao_segunda_opiniao_incorporada: 'Anotación de la segunda opinión incorporada',
  anotacao_segunda_opiniao_dispensada: 'Anotación de la segunda opinión descartada',
  criacao_achado: 'Hallazgo creado',
  edicao_achado: 'Hallazgo editado',
  exclusao_achado: 'Hallazgo eliminado',
  criacao_erro_tecnico: 'Error técnico registrado',
  edicao_erro_tecnico: 'Error técnico editado',
  exclusao_erro_tecnico: 'Error técnico eliminado',
  segmentacao_criada: 'Estructura pintada (segmentación)',
  segmentacao_alterada: 'Segmentación modificada',
  segmentacao_apagada: 'Segmentación borrada',
  transcricao_voz: 'Habla transcrita (voz)',
  voz_frase_aprendida: 'Frase de voz aprendida',
  voz_frase_esquecida: 'Frase de voz olvidada',
  vocabulario_termo_criado: 'Término del vocabulario creado',
  vocabulario_termo_editado: 'Término del vocabulario editado',
  vocabulario_sinonimo_criado: 'Sinónimo creado',
  vocabulario_sinonimo_removido: 'Sinónimo quitado',
  vocabulario_fichas_vinculadas: 'Términos vinculados a la ficha',
  vocabulario_ficha_desvinculada: 'Término desvinculado de la ficha',
  vocabulario_carga_vtri: 'Carga del vocabulario VTRI',
  terminologia_importacao: 'Importación de terminología (DeCS)',
  terminologia_edicao_ativada: 'Edición de terminología activada',
  vocabulario_ligacao_decs: 'Vocabulario vinculado al DeCS',
  vocabulario_ligacao_decidida: 'Vínculo con el DeCS revisado',
  vocabulario_rotulo_conferido: 'Nombre en otro idioma revisado',
  macro_criada: 'Macro creada',
  macro_editada: 'Macro editada',
  macro_desativada: 'Macro desactivada',
  limpeza_dados_demo: 'Datos de demostración borrados',
  compartilhamento_imagem: 'Imagen compartida',
  resposta_compartilhamento: 'Respuesta a un compartir',
  compartilhamento_desfeito: 'Compartir deshecho',
  prancha_enviada_email: 'Lámina enviada por correo',
  falha_envio_email: 'Correo no enviado (falla)',
  sugestao_enviada: 'Sugerencia enviada',
  sugestao_assumida: 'El curador asumió la sugerencia del profesor',
  envio_ao_curador: 'Profesor envió la ficha al curador (historial)',
  sugestao_andamento_alterado: 'Estado de la sugerencia modificado',
}

/**
 * FRANCES (07/12/2026, DeCS F5b - frances como idioma completo do site):
 * mesmas chaves do espanhol acima. Acao sem traducao aqui aparece em
 * portugues (rotuloAcao). Ao criar uma acao nova, acrescente aqui tambem.
 */
export const GRUPOS_FR: Record<string, string> = {
  acesso: 'Accès et sessions',
  cadastro: 'Inscription et demandes d’accès',
  usuarios: 'Utilisateurs',
  seguranca: 'Sécurité et erreurs',
  imagens: 'Images',
  curadoria: 'Curation',
  vocabulario: 'Vocabulaire et macros',
  manutencao: 'Maintenance',
  email: 'Partage et e-mail',
  sugestoes: 'Suggestions d’amélioration',
}

export const ENTIDADES_FR: Record<string, string> = {
  user: 'Utilisateur',
  curation: 'Fiche',
  orthanc_reference: 'Image',
  access_request: 'Demande d’accès',
  grupo_envio: 'Groupe d’envoi',
  pedido: 'Requête au serveur',
  audit_log: 'Audit',
  achado: 'Observation',
  erro_tecnico: 'Erreur technique',
  termo_vocabulario: 'Terme du vocabulaire',
  macro: 'Macro',
  sugestao: 'Suggestion',
  compartilhamento: 'Partage',
  sessao: 'Session',
  segmentacao: 'Segmentation',
  voz: 'Voix',
  imagem: 'Image',
}

export const ACOES_FR: Record<string, string> = {
  login: 'Connexion',
  falha_login: 'Connexion refusée (mot de passe incorrect)',
  conta_travada_por_tentativas: 'Compte bloqué après trop de mots de passe incorrects',
  logout: 'Déconnexion',
  troca_senha: 'Mot de passe changé',
  falha_troca_senha: 'Changement de mot de passe refusé',
  solicitacao_redefinicao_senha: 'Demande de réinitialisation du mot de passe',
  redefinicao_senha: 'Mot de passe réinitialisé',
  falha_segundo_fator: 'Code de la vérification en 2 étapes incorrect',
  segundo_fator_ativado: 'Connexion en 2 étapes activée',
  segundo_fator_desativado: 'Connexion en 2 étapes désactivée',
  codigo_recuperacao_usado: 'Code de récupération utilisé',
  codigos_recuperacao_regenerados: 'Codes de récupération remplacés par sécurité',
  novos_codigos_recuperacao: 'Nouveaux codes de récupération',
  segundo_fator_redefinido_pelo_admin: '2 étapes réinitialisées par l’administrateur',
  segundo_fator_redefinido_pelo_servidor: '2 étapes réinitialisées sur le serveur',
  encerramento_sessao_pelo_usuario: 'Accès fermé par la personne elle-même',
  encerramento_outras_sessoes: 'Autres accès fermés (Mes accès)',
  encerramento_sessoes_pelo_admin: 'Accès fermés par l’administrateur',
  encerramento_sessoes_de_todos: 'Accès de tous fermés',
  solicitacao_acesso_registrada: 'Demande d’accès enregistrée',
  confirmacao_email_solicitacao: 'E-mail de la demande confirmé',
  falha_confirmacao_email: 'Confirmation d’e-mail refusée',
  aprovacao_solicitacao_acesso: 'Demande approuvée par l’administrateur',
  aprovacao_automatica_solicitacao: 'Demande approuvée automatiquement (étudiant)',
  rejeicao_solicitacao_acesso: 'Demande refusée',
  solicitacao_duplicada_descartada: 'Demande en double écartée',
  criacao_usuario: 'Utilisateur créé',
  edicao_usuario: 'Utilisateur modifié',
  bloqueio_usuario: 'Utilisateur bloqué',
  desbloqueio_usuario: 'Utilisateur réactivé',
  exclusao_usuario: 'Utilisateur supprimé',
  atualizacao_foto_perfil: 'Photo de profil changée',
  remocao_foto_perfil: 'Photo de profil retirée',
  acesso_negado: 'Accès refusé (sans permission)',
  origem_recusada: 'Requête d’un autre site refusée',
  limite_excedido: 'Limite de requêtes dépassée',
  entrada_recusada: 'Donnée invalide refusée',
  erro_inesperado: 'Erreur inattendue du serveur',
  verificacao_integridade_auditoria: 'Vérification de l’intégrité de l’audit',
  acesso_imagem_negado: 'Accès à une image refusé',
  upload_imagem: 'Image DICOM envoyée',
  foto_convertida_dicom: 'Photo convertie en DICOM',
  aviso_envio_ciente: 'Avis d’envoi accepté (sans finalité diagnostique)',
  foto_janela_aberta: 'Envoi de photo ouvert (fenêtre de 5 min)',
  foto_recebida: 'Photo reçue depuis le téléphone',
  foto_enviada_analise: 'Photo envoyée pour analyse',
  foto_recusada: 'Photo refusée',
  termos_uso_aceitos: 'Conditions d’utilisation et Confidentialité acceptées',
  termos_uso_recusados: 'Conditions d’utilisation refusées (pas de connexion)',
  termo_ciencia_aceito: 'Déclaration de prise de connaissance acceptée',
  termo_ciencia_recusado: 'Déclaration de prise de connaissance refusée (pas de connexion)',
  imagem_enviada_analise: 'Image envoyée pour analyse',
  imagem_analise_para_fila: 'Image analysée mise dans la file de curation',
  imagem_analise_devolvida: 'Image analysée renvoyée avec un message',
  imagem_pessoal_retirada: 'Image personnelle retirée par son propriétaire',
  dados_paciente_informados: 'Données du patient et formulaire renseignés (chiffrés)',
  dados_paciente_lidos: 'Données du patient consultées',
  termo_paciente_lido: 'Formulaire d’autorisation du patient consulté',
  dados_paciente_anonimizados: 'Données du patient supprimées (anonymisation)',
  imagem_enviada_pessoas: 'Image envoyée à des personnes ou des groupes',
  grupo_envio_criado: 'Groupe d’envoi créé',
  grupo_envio_editado: 'Groupe d’envoi modifié',
  grupo_envio_apagado: 'Groupe d’envoi supprimé',
  grupo_convite_enviado: 'Invitation au groupe envoyée',
  grupo_link_criado: 'Lien d’invitation du groupe généré',
  grupo_link_cancelado: 'Lien d’invitation du groupe annulé',
  grupo_entrada_por_link: 'Entrée dans le groupe par le lien d’invitation',
  grupo_convite_cancelado: 'Invitation au groupe annulée par le propriétaire',
  grupo_convite_aceito: 'Invitation au groupe acceptée',
  grupo_convite_recusado: 'Invitation au groupe refusée',
  grupo_pedido_enviado: 'Demande d’entrée dans un groupe',
  grupo_pedido_cancelado: 'Demande d’entrée dans un groupe annulée',
  grupo_pedido_autorizado: 'Demande d’entrée dans un groupe autorisée',
  grupo_pedido_recusado: 'Demande d’entrée dans un groupe refusée',
  grupo_participante_retirado: 'Participant retiré du groupe par le propriétaire',
  grupo_participante_saiu: 'Participant sorti du groupe',
  grupo_imagem_enviada: 'Image envoyée au groupe (mode cours)',
  grupo_imagem_retirada: 'Image retirée du groupe',
  grupo_comentarios_ligados: 'Commentaires ouverts sur une image du groupe',
  grupo_comentarios_desligados: 'Commentaires fermés sur une image du groupe',
  grupo_comentario_enviado: 'Commentaire sur une image du groupe',
  grupo_comentario_respondido: 'Le propriétaire du groupe a répondu à un commentaire',
  grupo_comentario_apagado: 'Participant a supprimé son propre commentaire',
  sugestao_professor_enviada: 'L’enseignant a envoyé la fiche au curateur',
  sugestao_professor_guardada: 'L’enseignant a gardé l’image marquée dans Mes images',
  ficha_assumida: 'L’administrateur a repris une fiche en cours d’un autre curateur',
  aparelho_cadastrado: 'Appareil du réseau enregistré',
  aparelho_alterado: 'Appareil du réseau modifié',
  aparelho_liberado: 'Appareil du réseau autorisé',
  aparelho_bloqueado: 'Appareil du réseau bloqué',
  aparelho_testado: 'Test de connexion avec l’appareil',
  prancha_enviada_link: 'Planche envoyée à une autre personne (lien)',
  prancha_recebida_aberta: 'Planche reçue ouverte',
  anexo_curadoria_adicionado: 'Pièce jointe ajoutée à la curation',
  anexo_curadoria_removido: 'Pièce jointe retirée de la curation',
  upload_sem_preambulo_dicom: 'DICOM sans en-tête standard accepté',
  importacao_orthanc: 'Importation depuis Orthanc',
  anonimizacao_automatica: 'Anonymisation automatique',
  imagem_girada: 'Image pivotée',
  triagem_modalidade: 'Tri de la modalité',
  reconstrucao_panoramica: 'Reconstruction panoramique de la tomodensitométrie',
  consentimento_pesquisa_aceito: 'Consentement à la recherche accepté (mode défi)',
  consentimento_pesquisa_revogado: 'Consentement à la recherche retiré',
  cadastro_instituicao_registrado: 'Inscription d’institution enregistrée (attend l’e-mail)',
  confirmacao_cadastro_instituicao: 'Inscription d’institution confirmée par e-mail',
  falha_confirmacao_cadastro_instituicao: 'Mot de passe incorrect à la confirmation de l’inscription de l’institution',
  aprovacao_instituicao: 'Institution approuvée',
  recusa_instituicao: 'Institution refusée',
  edicao_instituicao: 'Institution modifiée',
  suspensao_instituicao: 'Institution suspendue',
  reativacao_instituicao: 'Institution réactivée',
  vinculo_nomes_instituicao: 'Anciens noms liés à une institution',
  indicacao_administrador_instituicao: '2e administrateur de l’institution proposé',
  aprovacao_administrador_instituicao: 'Proposition d’administrateur de l’institution approuvée',
  recusa_administrador_instituicao: 'Proposition d’administrateur de l’institution refusée',
  consulta_resultados_desafio: 'Consultation des résultats du mode défi (pseudonymisés)',
  exportacao_marcacoes_tc: 'Export des marquages de la tomodensitométrie (JSON)',
  reconstrucao_mpr: 'Reconstruction multiplanaire (MPR) enregistrée dans l’étude',
  reconstrucao_obliqua: 'Série par angulation générée dans la Station de travail',
  pasta_reformatacao: 'Reconstruction enregistrée dans le dossier personnel',
  pasta_rotacao3d: 'Acquisition en rotation de la 3D enregistrée dans le dossier personnel',
  pasta_panoramica: 'Panoramique (à partir du volume) enregistrée dans le dossier personnel',
  pasta_item_baixado: 'Élément du dossier personnel téléchargé (ZIP)',
  pasta_prancha_cortes: 'Planche de coupes téléchargée (PDF)',
  pasta_itens_vencidos: 'Éléments du dossier personnel supprimés par le délai de conservation (1 an)',
  pasta_item_apagado: 'Élément du dossier personnel supprimé',
  momento_registrado: 'Meilleur moment enregistré dans la Station',
  momento_apagado: 'Meilleur moment supprimé',
  aula_criada: 'Cours guidé de tomodensitométrie créé',
  aula_editada: 'Cours guidé de tomodensitométrie modifié',
  aula_compartilhada: 'Cours guidé partagé avec des groupes',
  aula_apagada: 'Cours guidé de tomodensitométrie supprimé',
  convite_criado: 'Invitation d’inscription générée (7 jours)',
  convite_aceito: 'Invitation d’inscription acceptée',
  convite_compartilhado: 'Images de l’invitation partagées (autorisé par la personne qui a invité)',
  convite_revogado: 'Invitation d’inscription révoquée',
  marcacao_canal_mandibular: 'Canal mandibulaire marqué sur la reconstruction',
  calibracao_medidas: 'Échelle des mesures calibrée par le curateur',
  calibracao_medidas_desfeita: 'Calibration des mesures annulée',
  moldura_recortada: 'Cadre blanc recadré',
  curadorias_zeradas: 'Curations remises à zéro (script)',
  prancha_gerada: 'Planche générée',
  criacao: 'Fiche de curation créée',
  edicao_curadoria: 'Fiche de curation modifiée',
  preenchimento_por_voz: 'Fiche remplie par la voix',
  aprovacao: 'Fiche approuvée',
  descarte: 'Fiche écartée',
  curadoria_reaberta: 'Fiche rouverte pour modification',
  arquivamento: 'Fiche archivée (sortie de circulation)',
  desarquivamento: 'Fiche désarchivée (remise en circulation)',
  solicitacao_segunda_opiniao: 'Second avis demandé',
  resposta_segunda_opiniao: 'Second avis rendu',
  aprovacao_pos_segunda_opiniao: 'Approuvée après second avis',
  descarte_pos_segunda_opiniao: 'Écartée après second avis',
  anotacao_segunda_opiniao_incorporada: 'Annotation du second avis intégrée',
  anotacao_segunda_opiniao_dispensada: 'Annotation du second avis écartée',
  criacao_achado: 'Observation créée',
  edicao_achado: 'Observation modifiée',
  exclusao_achado: 'Observation supprimée',
  criacao_erro_tecnico: 'Erreur technique enregistrée',
  edicao_erro_tecnico: 'Erreur technique modifiée',
  exclusao_erro_tecnico: 'Erreur technique supprimée',
  segmentacao_criada: 'Structure peinte (segmentation)',
  segmentacao_alterada: 'Segmentation modifiée',
  segmentacao_apagada: 'Segmentation supprimée',
  transcricao_voz: 'Parole transcrite (voix)',
  voz_frase_aprendida: 'Phrase vocale apprise',
  voz_frase_esquecida: 'Phrase vocale oubliée',
  vocabulario_termo_criado: 'Terme du vocabulaire créé',
  vocabulario_termo_editado: 'Terme du vocabulaire modifié',
  vocabulario_sinonimo_criado: 'Synonyme créé',
  vocabulario_sinonimo_removido: 'Synonyme retiré',
  vocabulario_fichas_vinculadas: 'Termes liés à la fiche',
  vocabulario_ficha_desvinculada: 'Terme délié de la fiche',
  vocabulario_carga_vtri: 'Chargement du vocabulaire VTRI',
  terminologia_importacao: 'Importation de terminologie (DeCS)',
  terminologia_edicao_ativada: 'Édition de terminologie activée',
  vocabulario_ligacao_decs: 'Vocabulaire lié au DeCS',
  // as duas abaixo chegam com o PR #322 (curadoria das ligacoes DeCS)
  vocabulario_ligacao_decidida: 'Lien avec le DeCS vérifié',
  vocabulario_rotulo_conferido: 'Nom dans une autre langue vérifié',
  macro_criada: 'Macro créée',
  macro_editada: 'Macro modifiée',
  macro_desativada: 'Macro désactivée',
  limpeza_dados_demo: 'Données de démonstration supprimées',
  compartilhamento_imagem: 'Image partagée',
  resposta_compartilhamento: 'Réponse à un partage',
  compartilhamento_desfeito: 'Partage annulé',
  prancha_enviada_email: 'Planche envoyée par e-mail',
  falha_envio_email: 'E-mail non envoyé (échec)',
  sugestao_enviada: 'Suggestion envoyée',
  sugestao_assumida: 'Le curateur a repris la suggestion de l’enseignant',
  envio_ao_curador: 'L’enseignant a envoyé la fiche au curateur (historique)',
  sugestao_andamento_alterado: 'Statut de la suggestion modifié',
}
