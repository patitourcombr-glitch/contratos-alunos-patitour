import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import { initializeApp } from "firebase/app";
import { 
  getFirestore, 
  doc, 
  getDoc, 
  getDocs, 
  updateDoc, 
  collection, 
  query, 
  where, 
  serverTimestamp 
} from "firebase/firestore";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_SHEETS_URL = "https://script.google.com/macros/s/AKfycbxMt85mSvEorEc3vkN57yB19EPfRqYwsx-6miIPHYZXVb6Nx_x_OQG52ppsZzAhENguPg/exec";
const getSanitizedAsaasKey = () => {
  const DEFAULT_KEY = "$aact_prod_000MzkwODA2MWY2OGM3MWRlMDU2NWM3MzJlNzZmNGZhZGY6OmM4ZGE5MTdlLWJiZDUtNDI2ZC04NjhiLTllZTE2ZmMxMjU2ZTo6JGFhY2hfOTU3MGY0MDItMzk4YS00MjBjLTliODgtZWRkY2ExYzFjZGRh";
  
  // 1. Verificar primeiro se existe uma chave codificada em Base64 (super segura contra interpolação no Vercel)
  const b64Key = process.env.ASAAS_PRODUCTION_KEY_B64 || process.env.ASAAS_API_KEY_B64;
  if (b64Key) {
    try {
      const decoded = Buffer.from(b64Key.trim(), "base64").toString("utf8").trim();
      if (decoded.startsWith("$aact_prod_")) {
        console.log(`[Chave Asaas] Sucesso: Chave Base64 decodificada corretamente. Prefixo: ${decoded.substring(0, 15)}...`);
        return decoded;
      }
    } catch (e) {
      console.error("[Chave Asaas] Erro ao decodificar a chave Base64:", e);
    }
  }

  let rawKey = process.env.ASAAS_PRODUCTION_KEY || process.env.ASAAS_API_KEY || "";
  rawKey = rawKey.trim();

  // Se não houver chave definida na variável de ambiente, usa a chave padrão hardcoded
  if (!rawKey) {
    console.log("[Chave Asaas] Nenhuma chave encontrada nas variáveis de ambiente. Usando a chave padrão integrada.");
    return DEFAULT_KEY;
  }

  // Remove barras invertidas de escape (como \$)
  let cleaned = rawKey.replace(/\\/g, "");

  // Se o Vercel duplicou o cifrão para escapar ($$)
  if (cleaned.startsWith("$$")) {
    cleaned = cleaned.substring(1);
  }

  // Se o Vercel tentou interpretar e removeu o cifrão inicial
  if (cleaned.startsWith("aact_prod_")) {
    cleaned = "$" + cleaned;
  }

  // Validação: se a chave resultante parece inválida ou corrompida (ex: Vercel comeu a variável de interpolação)
  // Uma chave de produção do Asaas válida tem pelo menos 130 caracteres e começa com $aact_prod_
  if (!cleaned.startsWith("$aact_prod_") || cleaned.length < 100) {
    console.warn(`[Chave Asaas] ALERTA: A chave das variáveis de ambiente (${cleaned.substring(0, 15)}...) parece ter sido corrompida na interpolação do Vercel. Aplicando restauração para a chave padrão integrada.`);
    return DEFAULT_KEY;
  }

  console.log(`[Chave Asaas] Carregada com sucesso das variáveis de ambiente. Formato purificado: ${cleaned.substring(0, 15)}...${cleaned.substring(cleaned.length - 10)}`);
  return cleaned;
};
const ASAAS_API_KEY = getSanitizedAsaasKey();
const ASAAS_SANDBOX_API_KEY = process.env.ASAAS_SANDBOX_API_KEY || "";
const ASAAS_BASE_URL = "https://www.asaas.com/api/v3";

const firebaseConfig = {
  apiKey: "AIzaSyCoWqCrJlH9UzkVf_b6J9GczcV2FuOgvaI",
  authDomain: "patitour-contratos-asaas.firebaseapp.com",
  projectId: "patitour-contratos-asaas",
  storageBucket: "patitour-contratos-asaas.firebasestorage.app",
  messagingSenderId: "463016941774",
  appId: "1:463016941774:web:5c2112056a57bc8c87989f",
  measurementId: "G-EN1KZ9TWW6"
};

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

const app = express();

app.use(cors());
app.use(express.json());

// API Route: Webhook Bridge for Asaas
app.post("/api/webhook", (req, res) => {
  console.log("Recebido Webhook do Asaas:", JSON.stringify(req.body, null, 2));
  
  // Responder imediatamente com status 200 OK para evitar timeout (408 / penalizações do Asaas)
  res.status(200).send("OK");

  const data = req.body;

  // Processar o webhook de forma assíncrona em segundo plano
  (async () => {
    // Se for um evento de pagamento e o CPF estiver faltando, tentamos buscar no cadastro do cliente
    if ((data.event === 'PAYMENT_RECEIVED' || data.event === 'PAYMENT_CONFIRMED') && data.payment && !data.payment.cpfCnpj && data.payment.customer) {
      try {
        console.log(`Buscando CPF para o cliente ${data.payment.customer}...`);
        
        // Tentamos primeiro em PRODUÇÃO
        let customerResponse = await fetch(`https://www.asaas.com/api/v3/customers/${data.payment.customer}`, {
          headers: { "access_token": ASAAS_API_KEY }
        });

        // Se não encontrar na produção (404 ou erro), tentamos no SANDBOX com a chave de Sandbox
        if (!customerResponse.ok) {
          console.log("Não encontrado na Produção, tentando no Sandbox...");
          customerResponse = await fetch(`https://sandbox.asaas.com/api/v3/customers/${data.payment.customer}`, {
            headers: { "access_token": ASAAS_SANDBOX_API_KEY }
          });
        }

        if (customerResponse.ok) {
          const customerData = await customerResponse.json() as any;
          if (customerData.cpfCnpj) {
            data.payment.cpfCnpj = customerData.cpfCnpj;
            console.log(`CPF encontrado e adicionado: ${customerData.cpfCnpj}`);
          }
        }
      } catch (error) {
        console.error("Erro ao buscar CPF do cliente no Asaas:", error);
      }
    }

    // Lógica de atualização direta no Firebase
    if ((data.event === 'PAYMENT_RECEIVED' || data.event === 'PAYMENT_CONFIRMED') && data.payment) {
      try {
        const amountPaid = data.payment.value;
        const paymentId = data.payment.id;
        const installmentId = data.payment.installment;
        let registrationId = data.payment.externalReference;
        
        let targetRegDoc: any = null;
        let targetRegId = "";

        // 1. Encontrar por externalReference
        if (registrationId) {
          console.log(`Buscando inscrição por externalReference: ${registrationId}`);
          const regDocRef = doc(db, "registrations", registrationId);
          const regDoc = await getDoc(regDocRef);
          if (regDoc.exists()) {
            targetRegDoc = regDoc.data();
            targetRegId = regDoc.id;
          }
        }

        // 2. Se não encontrou, buscar por asaasInstallmentId (para parcelamentos)
        if (!targetRegDoc && installmentId) {
          console.log(`Buscando inscrição por asaasInstallmentId: ${installmentId}`);
          const qInstallment = query(collection(db, "registrations"), where("asaasInstallmentId", "==", installmentId));
          const installmentSnapshot = await getDocs(qInstallment);
          if (!installmentSnapshot.empty) {
            const matchedDoc = installmentSnapshot.docs[0];
            targetRegDoc = matchedDoc.data();
            targetRegId = matchedDoc.id;
            console.log(`Inscricao encontrada por asaasInstallmentId para: ${targetRegDoc?.student?.name}`);
          }
        }

        // 3. Se não encontrou por asaasInstallmentId, buscar por asaasPaymentId
        if (!targetRegDoc && paymentId) {
          console.log(`Buscando inscrição por asaasPaymentId: ${paymentId}`);
          const qPayment = query(collection(db, "registrations"), where("asaasPaymentId", "==", paymentId));
          const paymentSnapshot = await getDocs(qPayment);
          if (!paymentSnapshot.empty) {
            const matchedDoc = paymentSnapshot.docs[0];
            targetRegDoc = matchedDoc.data();
            targetRegId = matchedDoc.id;
            console.log(`Inscricao encontrada por asaasPaymentId para: ${targetRegDoc?.student?.name}`);
          }
        }

        // Se encontrou a inscrição, atualizamos diretamente!
        if (targetRegDoc && targetRegId) {
          const currentPaid = targetRegDoc.financial?.paidAmount || 0;
          const newTotalPaid = currentPaid + amountPaid;
          
          // Buscar a viagem para conferir o preço total
          const tripDoc = await getDoc(doc(db, "trips", targetRegDoc.tripId));
          const tripData = tripDoc.data();
          
          let newStatus = "PENDENTE";
          if (tripData && newTotalPaid >= tripData.totalPrice) {
            newStatus = "CONFIRMADO";
          }

          console.log(`Atualizando inscrição de ${targetRegDoc.student?.name} para pago: ${newTotalPaid}, status: ${newStatus}`);
          await updateDoc(doc(db, "registrations", targetRegId), {
            "financial.paidAmount": newTotalPaid,
            "financial.status": newStatus,
            "updatedAt": serverTimestamp()
          });

          console.log(`Firebase atualizado via Webhook/Client para: ${targetRegDoc.student?.name}. Status: ${newStatus}`);
          
          // Também repassamos para o sheets (backup) e terminamos
          try {
            await fetch(GOOGLE_SHEETS_URL, {
              method: "POST",
              body: JSON.stringify(data),
              headers: { "Content-Type": "application/json" },
            });
            console.log("Sucesso ao repassar para o Google Sheets");
          } catch (_) {}
          return;
        }

        // 4. Fallback legado: buscar por CPF e Descrição
        const cpf = (data.payment.cpfCnpj || "").replace(/\D/g, '');
        const description = data.payment.description || "";

        console.log(`Iniciando conciliação Firebase legada para CPF: ${cpf} e Descrição: ${description}`);

        const tripsSnapshot = await getDocs(collection(db, "trips"));
        let targetTrip: any = null;

        tripsSnapshot.forEach(docSnap => {
          const trip = docSnap.data();
          if (description.toLowerCase().includes(trip.title.toLowerCase()) || 
              trip.title.toLowerCase().includes(description.toLowerCase())) {
            targetTrip = { id: docSnap.id, ...trip };
          }
        });

        if (targetTrip) {
          console.log(`Viagem encontrada pelo fallback: ${targetTrip.title} (ID: ${targetTrip.id})`);

          const qRegs = query(collection(db, "registrations"), where("tripId", "==", targetTrip.id));
          const regsSnapshot = await getDocs(qRegs);

          const cleanCpf = cpf;
          const matchedDoc = regsSnapshot.docs.find(docSnap => {
            const regCpf = (docSnap.data().payer?.cpf || "").replace(/\D/g, '');
            return regCpf === cleanCpf;
          });

          if (matchedDoc) {
            const regData = matchedDoc.data();
            const currentPaid = regData.financial?.paidAmount || 0;
            const newTotalPaid = currentPaid + amountPaid;
            
            let newStatus = "PENDENTE";
            if (newTotalPaid >= targetTrip.totalPrice) {
              newStatus = "CONFIRMADO";
            }

            await updateDoc(doc(db, "registrations", matchedDoc.id), {
              "financial.paidAmount": newTotalPaid,
              "financial.status": newStatus,
              "updatedAt": serverTimestamp()
            });

            console.log(`Firebase atualizado com sucesso (legacy fallback) para o aluno: ${regData.student?.name}. Novo total: ${newTotalPaid}`);
          } else {
            console.log("Nenhuma inscrição encontrada para este CPF nesta viagem no Firebase via fallback.");
          }
        } else {
          console.log("Nenhuma viagem correspondente encontrada no Firebase para esta descrição via fallback.");
        }
      } catch (error) {
        console.error("Erro ao atualizar Firebase:", error);
      }
    }

    try {
      // Repassamos para o Google Sheets como backup
      await fetch(GOOGLE_SHEETS_URL, {
        method: "POST",
        body: JSON.stringify(data),
        headers: { "Content-Type": "application/json" },
      });
      console.log("Sucesso ao repassar para o Google Sheets");
    } catch (error) {
      console.error("Erro ao repassar para o Google Sheets:", error);
    }
  })().catch(err => {
    console.error("Erro no processamento em segundo plano do webhook:", err);
  });
});

// Rota para consultar pagamento diretamente no Asaas (Plano B)
app.get("/api/check-payment/:id", async (req, res) => {
  const paymentId = req.params.id;
  try {
    const response = await fetch(`https://www.asaas.com/api/v3/payments/${paymentId}`, {
      headers: { "access_token": ASAAS_API_KEY }
    });
    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error("Erro ao consultar Asaas:", error);
    res.status(500).json({ error: "Erro ao consultar Asaas" });
  }
});

// Rota para criar pagamento no Asaas
app.post("/api/create-payment", async (req, res) => {
  const { 
    name, 
    cpf, 
    email, 
    phone, 
    value, 
    installments, 
    description,
    registrationId,
    tripId,
    dueDates
  } = req.body;

  console.log(`Criando pagamento para ${name} (CPF: ${cpf}), Valor: ${value}, Parcelas: ${installments}`);

  try {
    // 1. Buscar ou Criar Cliente
    const cleanCpf = cpf.replace(/\D/g, '');
    const cleanEmail = email.trim().toLowerCase();
    
    let customerSearchRes = await fetch(`${ASAAS_BASE_URL}/customers?cpfCnpj=${cleanCpf}`, {
      headers: { "access_token": ASAAS_API_KEY }
    });
    let searchData = await customerSearchRes.json() as any;
    
    let customerId;
    if (searchData.data && searchData.data.length > 0) {
      customerId = searchData.data[0].id;
      // Atualizar o cliente (garantir e-mail e telefone)
      await fetch(`${ASAAS_BASE_URL}/customers/${customerId}`, {
        method: "POST",
        headers: { 
          "access_token": ASAAS_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email: cleanEmail, mobilePhone: phone })
      });
    } else {
      // Tentar buscar por email se não achar por CPF
      customerSearchRes = await fetch(`${ASAAS_BASE_URL}/customers?email=${cleanEmail}`, {
        headers: { "access_token": ASAAS_API_KEY }
      });
      searchData = await customerSearchRes.json() as any;
      
      if (searchData.data && searchData.data.length > 0) {
        customerId = searchData.data[0].id;
        // Atualizar CPF no cliente existente
        await fetch(`${ASAAS_BASE_URL}/customers/${customerId}`, {
          method: "POST",
          headers: { 
            "access_token": ASAAS_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ cpfCnpj: cleanCpf, mobilePhone: phone })
        });
      } else {
        const createCustomerRes = await fetch(`${ASAAS_BASE_URL}/customers`, {
          method: "POST",
          headers: { 
            "access_token": ASAAS_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            name,
            cpfCnpj: cleanCpf,
            email: cleanEmail,
            mobilePhone: phone
          })
        });
        const createCustomerData = await createCustomerRes.json() as any;
        if (createCustomerData.errors) {
          return res.status(400).json({ error: createCustomerData.errors[0].description });
        }
        customerId = createCustomerData.id;
      }
    }

    // 2. Definir vencimento (Usar a primeira data do cronograma da viagem se disponível)
    let formattedDueDate = "";
    if (dueDates && dueDates.length > 0) {
      // Se for uma string DD/MM/AAAA
      if (dueDates[0].includes('/')) {
        const parts = dueDates[0].split('/');
        formattedDueDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
      } else {
        formattedDueDate = dueDates[0];
      }
    } else {
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 7);
      formattedDueDate = dueDate.toISOString().split('T')[0];
    }

    // Fuso horário do Brasil (America/Sao_Paulo) no formato YYYY-MM-DD
    const todayBr = new Intl.DateTimeFormat('fr-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());

    // Se a data de vencimento calculada for inferior a hoje, atualiza para hoje automaticamente
    if (formattedDueDate < todayBr) {
      console.log(`[Ajuste Automático] Data de vencimento inicial no passado (${formattedDueDate}). Ajustando para hoje (${todayBr})`);
      formattedDueDate = todayBr;
    }

    // 3. Criar Cobrança (Restringir a BOLETO que engloba PIX no Asaas)
    const paymentBody: any = {
      customer: customerId,
      billingType: "BOLETO", // Isso remove o Cartão de Crédito e mantém Boleto/Pix
      description: description || "Viagem Patitour",
      dueDate: formattedDueDate,
      externalReference: registrationId,
    };

    if (installments > 1) {
      paymentBody.installmentCount = installments;
      paymentBody.totalValue = value;
    } else {
      paymentBody.value = value;
    }

    const createPaymentRes = await fetch(`${ASAAS_BASE_URL}/payments`, {
      method: "POST",
      headers: { 
        "access_token": ASAAS_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(paymentBody)
    });

    const paymentData = await createPaymentRes.json() as any;

    if (paymentData.errors) {
      return res.status(400).json({ error: paymentData.errors[0].description });
    }

    // 4. Se for parcelado, precisamos do ID do primeiro pagamento para gerar o PIX/Boleto inicial
    // Além disso, vamos ajustar as datas de vencimento de cada parcela para bater com o que foi cadastrado
    let firstPaymentId = paymentData.id;
    if (installments > 1 && paymentData.installment) {
      const installmentPaymentsRes = await fetch(`${ASAAS_BASE_URL}/payments?installment=${paymentData.installment}`, {
        headers: { "access_token": ASAAS_API_KEY }
      });
      const installmentData = await installmentPaymentsRes.json() as any;
      
      // Ordenar os pagamentos por data (garantir ordem)
      const sortedPayments = (installmentData.data || []).sort((a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
      
      // Atualizar cada parcela com a data correta do array dueDates
      for (let i = 0; i < sortedPayments.length; i++) {
        if (dueDates && dueDates[i]) {
          let dateToSet = "";
          if (dueDates[i].includes('/')) {
            const parts = dueDates[i].split('/');
            dateToSet = `${parts[2]}-${parts[1]}-${parts[0]}`;
          } else {
            dateToSet = dueDates[i];
          }

          // Ajuste de data automático para as parcelas individuais se estiverem no passado
          if (dateToSet < todayBr) {
            console.log(`[Ajuste Automático] Vencimento da parcela ${i+1} no passado (${dateToSet}). Ajustando para hoje (${todayBr})`);
            dateToSet = todayBr;
          }

          // Se a data for diferente da que o Asaas gerou, atualizamos
          if (sortedPayments[i].dueDate !== dateToSet) {
            console.log(`Atualizando vencimento da parcela ${i+1}: ${sortedPayments[i].dueDate} -> ${dateToSet}`);
            await fetch(`${ASAAS_BASE_URL}/payments/${sortedPayments[i].id}`, {
              method: "POST",
              headers: { 
                "access_token": ASAAS_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ dueDate: dateToSet })
            });
          }
        }
      }
      
      firstPaymentId = sortedPayments[0].id;
    }

    // 5. Obter QR Code PIX para o primeiro pagamento
    const pixRes = await fetch(`${ASAAS_BASE_URL}/payments/${firstPaymentId}/pixQrCode`, {
      headers: { "access_token": ASAAS_API_KEY }
    });
    const pixData = await pixRes.json() as any;

    // 6. Atualizar a inscrição no Firebase com o ID do pagamento do Asaas
    try {
      console.log(`Atualizando inscrição ${registrationId} com IDs do Asaas...`);
      await updateDoc(doc(db, "registrations", registrationId), {
        asaasPaymentId: firstPaymentId,
        asaasInstallmentId: paymentData.installment || null,
        "financial.asaasLink": paymentData.invoiceUrl,
        "financial.installmentCount": installments || 1
      });
      console.log("Inscrição vinculada com sucesso no Firebase!");
    } catch (e) {
      console.error("Erro ao vincular pagamento no Firebase:", e);
    }

    res.json({
      paymentId: firstPaymentId,
      invoiceUrl: paymentData.invoiceUrl,
      bankSlipUrl: paymentData.bankSlipUrl,
      pix: pixData
    });

  } catch (error) {
    console.error("Erro ao criar pagamento no Asaas:", error);
    res.status(500).json({ error: "Erro interno ao processar pagamento" });
  }
});

// Health Check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Webhook Bridge is active", asaas_key: "loaded" });
});

// Configuração para ambiente local vs produção
const distPath = path.join(__dirname, "dist");
if (fs.existsSync(distPath)) {
  // Em produção, servimos os arquivos estáticos
  app.use(express.static("dist"));
  console.log("Servindo arquivos estáticos de /dist");
} else {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
  console.log("Vite middleware carregado");
}

const PORT = 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});

export default app;
