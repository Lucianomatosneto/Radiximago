# Homologação: ensaiar uma versão antes de publicar

A homologação é uma **segunda cópia do Radix no mesmo computador**, com banco, imagens, senhas e endereços próprios. Serve para abrir uma versão nova e conferir as telas **sem tocar no site no ar**. Só tem dados inventados.

| | Produção | Homologação |
|---|---|---|
| Endereço | `https://app.radiximago.com.br` | `http://localhost:3100`, só neste computador |
| Pasta | a de sempre | ao lado dela, com `-homologacao` no nome |
| Dados | os do sistema | três contas de teste e uma tomografia inventada |
| E-mail | enviado de verdade | caixa falsa em `http://localhost:8125` |
| Internet, cópia de segurança e voz | ligadas | não existem nela |

Ela não liga sozinha com o computador.

## Como usar

No PowerShell, na pasta do Radix:

1. **Ligar com a versão que será publicada.** A primeira vez demora, porque baixa e monta tudo.

   ```powershell
   .\scripts\homologacao.ps1 ligar -Versao producao218
   ```

   Deve terminar com "Homologacao ligada". Sem `-Versao`, usa o que está em desenvolvimento (`redesign-ui`).

2. **Ver as senhas.** Cada vez que o comando roda, as senhas mudam.

   ```powershell
   .\scripts\homologacao.ps1 acesso
   ```

3. **Entrar** em `http://localhost:3100`. O administrador e o curador pedem também um código de 6 números:

   ```powershell
   .\scripts\homologacao.ps1 codigo
   ```

4. **Desligar ao terminar**, para liberar a memória do computador. Os dados de ensaio ficam guardados.

   ```powershell
   .\scripts\homologacao.ps1 desligar
   ```

Se a internet cair no meio, rode o mesmo comando de novo: ele continua de onde parou.

Outros comandos: `estado` mostra o que está ligado e quanta memória usa; `apagar` limpa os dados de ensaio, depois de pedir a palavra APAGAR.

## Roteiro mínimo antes de publicar

1. Entrar como curador e abrir a tomografia inventada na Estação: os três planos e o 3D aparecem.
2. Pintar um traço, esperar "Salvo às", recarregar a página: o traço continua lá.
3. Medir uma distância e recarregar: a medida continua lá.
4. Entrar como estudante: o aceite dos Termos aparece.
5. Fazer o que a versão mudou.

## Regras

- **Nunca** pôr nela imagem ou dado de paciente, nem senha da produção.
- Se a homologação falhar, a versão não vai para a produção até entender por quê.

## Limites

- O computador precisa de memória para as duas ao mesmo tempo. Se o site no ar ficar lento, desligue a homologação.
- Ela ocupa espaço em disco, no mesmo Docker do site. Disco cheio também pararia o site: confira se há pelo menos 20 GB livres antes da primeira vez (folga escolhida por precaução, não medida) e use `apagar` quando não for mais usar.
- A tomografia inventada é pequena (80 cortes). Ela não mostra lentidão de exame grande, nem se a pintura acerta um dente de verdade.
- O endereço é `localhost`, sem `https` nem o túnel da internet. Problema que só aparece pela internet não aparece ali.
- Os termos do DeCS não são carregados.
- Os testes do script usam o PowerShell 7. O Windows PowerShell 5.1 não é testado.

## Como a separação é garantida

- `docker-compose.homologacao.yml` usa os mesmos serviços da produção, com outro nome de projeto, outros nomes, portas e volumes. `backend/tests/test_homologacao.py` compara as duas montagens e reprova qualquer coisa dividida.
- `scripts/homologacao.ps1` só age numa pasta que ele mesmo criou, com o git dela.
- `backend/scripts/semear_homologacao.py` recusa qualquer banco sem "homologacao" no nome.
- `.github/workflows/orthanc-troca.yml` usa a montagem dela para ensaiar a troca do Orthanc: ver `docs/TROCA_DO_ORTHANC.md`.
- `.github/workflows/homologacao.yml` liga duas instalações juntas, com o Docker de verdade, e compara um retrato da primeira antes e depois de ligar, usar e apagar a segunda.
