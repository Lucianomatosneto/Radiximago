# Troca do Orthanc na produção

O Orthanc é o servidor que guarda as imagens. A produção usa a versão `26.6.1` (Orthanc 1.12.11); o ramo principal já usa outra (Orthanc 1.13.1). Este documento diz o que o ensaio provou e como trocar.

**Situação: ensaiado, não feito.** Trocar na produção depende da autorização do Luciano (RDX-254).

## O que o ensaio provou

O ensaio roda no GitHub com exames inventados, na montagem da homologação (`.github/workflows/orthanc-troca.yml`). Usa as duas imagens exatas, pelo código de verdade do Radix: envio pela tela, envio por aparelho da rede, anonimização, busca, visualização pela portaria das imagens.

| Pergunta | Resultado em 31/12/2026 |
|---|---|
| Os arquivos guardados mudam na troca? | Não. Idênticos (SHA-256), pelo Orthanc e no disco |
| Índice, anotações internas e lista de aparelhos? | Iguais |
| A anonimização muda? | Não. Conteúdo idêntico, byte a byte, em tomografia, radiografia e radiografia comprimida. Só muda a assinatura do programa que gravou o arquivo (`ImplementationVersionName` e `ImplementationClassUID`) |
| Busca, miniaturas, cortes e ordem dos cortes? | Iguais |
| Mandar de novo um arquivo antigo cria cópia? | Não |
| Dá para voltar à versão antiga com os mesmos dados? | **Sim**, inclusive com exames que chegaram pela nova, e dá para ir de novo depois |
| E voltar pela cópia? | Sim, tudo o que havia na cópia volta igual. O que chegou **depois** dela se perde, e o banco fica com fichas sem imagem. Por isso é o último recurso |

A versão nova muda uma coisa no índice: passa a exigir que cada imagem apareça uma vez só. Num índice com repetição ela pode não ligar (não ensaiado). O passo 3 confere isso antes.

### O que o ensaio não prova

- Os dados da produção: são outros, e em maior quantidade. O ensaio usa cerca de 100 imagens.
- O tempo que a cópia leva no notebook.
- As telas no navegador com as duas versões. O ensaio pede as imagens pelo mesmo endereço das telas, sem abrir as telas.
- O `atualizar.ps1` e o Windows. O ensaio troca a imagem direto no Docker, e roda os comandos marcados deste roteiro no PowerShell 7 do Linux, e não no PowerShell do Windows.

## Roteiro

Sem pressa e com o carregador ligado. As imagens ficam fora do ar do passo 2 ao 4; o resto do site continua. Cada bloco é um comando no PowerShell, na pasta do Radix. **Se um dos passos 1 a 4 não mostrar o esperado, pare ali**, rode `docker start radix-orthanc`, para as imagens voltarem, e mande um print. O Orthanc parado à mão não volta sozinho.

Antes, quem prepara a versão tira dela o ajuste que segura a imagem antiga no `docker-compose.yml`.

**1. Baixar a imagem nova antes, com o site no ar.** Termina com o nome da imagem.

```powershell
docker pull orthancteam/orthanc@sha256:50c85939a9b4f5755d09f298e54cba420ec208cd21a5d95e1cb8adc76f181d86
```

**2. Parar o Orthanc e copiar.** Precisa de espaço livre de umas duas vezes o tamanho das imagens. Tem de aparecer `COPIA CONFERIDA`: o comando abre a cópia e compara com o original, arquivo por arquivo. Se já houver uma cópia de uma tentativa anterior, ele não grava por cima e avisa: pare e pergunte.

<!-- ensaio: parar -->
```powershell
docker stop radix-orthanc
```

<!-- ensaio: copiar -->
```powershell
docker exec radix-backup sh -c "test ! -e /backups/antes-da-troca-do-orthanc.tar.gz || { echo JA EXISTE UMA COPIA, NAO MEXI NELA; exit 1; }; tar -czf /backups/antes-da-troca-do-orthanc.tar.gz -C / orthanc_data && mkdir /tmp/conferir && tar -xzf /backups/antes-da-troca-do-orthanc.tar.gz -C /tmp/conferir && diff -r /orthanc_data /tmp/conferir/orthanc_data && echo COPIA CONFERIDA; rm -rf /tmp/conferir"
```

**3. Conferir o índice.** Tem de aparecer `ok 0 0` (íntegro, sem repetição). `PENDENTE` quer dizer que o Orthanc não terminou de gravar ao parar: ligue, espere um minuto e volte ao passo 2.

<!-- ensaio: indice -->
```powershell
docker run --rm --network none --volumes-from radix-orthanc:ro --entrypoint python "$(docker inspect -f '{{.Image}}' radix-api)" -c "import os, sqlite3; i = '/var/lib/orthanc/db/index'; b = sqlite3.connect(f'file:{i}?immutable=1', uri=True); print('PENDENTE') if os.path.exists(i + '-wal') and os.path.getsize(i + '-wal') else print(b.execute('PRAGMA integrity_check').fetchone()[0], *(len(b.execute(f'SELECT {c} FROM {t} GROUP BY {c} HAVING COUNT(*) > 1').fetchall()) for t, c in (('Resources', 'publicId'), ('AttachedFiles', 'uuid'))))"
```

**4. Publicar a versão preparada.** Ela liga o Orthanc já com a imagem nova. Se ele parar no meio ou você cancelar, o aviso "nada foi mudado" vale para o site, mas o Orthanc continua parado: rode `docker start radix-orthanc`.

```powershell
.\scripts\atualizar.ps1
```

**5. Conferir na tela:** abrir uma radiografia e uma tomografia antigas; enviar uma imagem de teste e abri-la; ver se o Orthanc está no ar em Integrações.

**6. Apagar a cópia do passo 2** quando tudo estiver conferido, em até 14 dias (é o prazo prometido na Política de Privacidade). O arquivo é `backups\antes-da-troca-do-orthanc.tar.gz`.

## Se precisar voltar

Voltar à versão de antes, com os mesmos dados. No ensaio, a imagem antiga abriu tudo, e nada se perdeu. Troque o número pelo da versão que estava no ar:

```powershell
.\scripts\atualizar.ps1 -Versao producao224
```

**Só se a versão antiga não abrir os dados, e com orientação:** refazer tudo pela cópia. Apaga o que há no servidor de imagens e perde o que chegou depois do passo 2. O comando para o Orthanc antes, e só mexe se ele parou. Tem de terminar com `REFEITO`.

<!-- ensaio: refazer -->
```powershell
docker stop radix-orthanc; if ($LASTEXITCODE -eq 0) { docker run --rm --network none --volumes-from radix-orthanc --volumes-from radix-backup --entrypoint sh postgres:16-alpine -c "tar -tzf /backups/antes-da-troca-do-orthanc.tar.gz > /dev/null && find /var/lib/orthanc/db -mindepth 1 -delete && tar -xzf /backups/antes-da-troca-do-orthanc.tar.gz -C /var/lib/orthanc/db --strip-components=1 && echo REFEITO" }
```

Depois de `REFEITO`:

<!-- ensaio: ligar -->
```powershell
docker start radix-orthanc
```

## Para quem mantém

- Os blocos marcados com `<!-- ensaio: ... -->` são lidos deste arquivo e rodados pelo ensaio no PowerShell, só com os nomes da homologação no lugar. Mudou o comando aqui, o ensaio prova o novo.
- O ensaio roda de novo quando o `docker-compose.yml` muda. Depois de publicada a troca, atualizar `ORTHANC_ANTIGO` no workflow.
- `ensaio.sh` se recusa a rodar numa pasta com `.env` ou num computador que já tenha uma homologação.
