import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { mockService } from '../../services/mockService';
import { Trip, StudentRegistration } from '../../types';
import { generateInfinitePDF } from '../../services/pdfService';

const ContractSuccess: React.FC = () => {
  const { tripId } = useParams();
  const [trip, setTrip] = React.useState<Trip | null>(null);
  const [registration, setRegistration] = React.useState<StudentRegistration | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [installmentCount, setInstallmentCount] = useState(1);
  const [paymentResult, setPaymentResult] = useState<any>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showPaymentOptions, setShowPaymentOptions] = useState(false);
  const studentName = localStorage.getItem('last_student_name') || 'Aluno';

  const getTodayBrFormat = () => {
    const today = new Date();
    const d = String(today.getDate()).padStart(2, '0');
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const y = today.getFullYear();
    return `${d}/${m}/${y}`;
  };

  const getActiveInstallments = (currentTrip: Trip) => {
    if (!currentTrip.installments || currentTrip.installments.length === 0) return [];
    return currentTrip.installments.filter(inst => {
      if (!inst.date) return false;
      const parts = inst.date.split('/');
      if (parts.length !== 3) return false;
      const instDate = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      instDate.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffTime = today.getTime() - instDate.getTime();
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      return diffDays <= 5; // Mantém se não expirou há mais de 5 dias
    });
  };

  const getMaximumAllowedInstallments = (currentTrip: Trip) => {
    if (!currentTrip.installments || currentTrip.installments.length === 0) {
      return currentTrip.maxInstallments || 1;
    }
    const active = getActiveInstallments(currentTrip);
    return active.length > 0 ? active.length : 1;
  };

  React.useEffect(() => {
    if (trip) {
      const maxAllowed = getMaximumAllowedInstallments(trip);
      setInstallmentCount(prev => prev > maxAllowed ? maxAllowed : prev);
    }
  }, [trip]);

  React.useEffect(() => {
    if (tripId) {
      mockService.getTrip(tripId).then(existingTrip => {
        setTrip(existingTrip);
        // Se a viagem tiver parcelas configuradas, usar o tamanho da lista como máximo se for maior
        if (existingTrip && existingTrip.installments && existingTrip.installments.length > 1) {
          // Mantém o estado sincronizado
        }
      });
      mockService.getRegistrationsByTrip(tripId).then(regs => {
        // Get the latest one for this name (simple local simulation)
        const mine = [...regs].reverse().find(r => r.student.name === studentName);
        if (mine) setRegistration(mine);
      });
    }
  }, [tripId, studentName]);

  const handlePay = async () => {
    if (!trip || !registration) {
      alert('Dados não encontrados. Por favor, recarregue a página.');
      return;
    }
    setIsProcessing(true);
    try {
      const response = await fetch('/api/create-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: registration.payer?.name || registration.responsible.name,
          cpf: (registration.payer?.cpf || registration.responsible.cpf).replace(/\D/g, ''),
          email: registration.responsible.email,
          phone: registration.responsible.phone,
          value: trip.totalPrice,
          installments: installmentCount,
          description: `Viagem: ${trip.title} | Escola: ${trip.school} | Data: ${trip.date} | Aluno: ${registration.student.name} | Turma: ${registration.student.class}` + (installmentCount === 1 ? ` | Parcela 1 de 1` : ''),
          registrationId: registration.id,
          tripId: trip.id,
          dueDates: (() => {
            if (!trip.installments || trip.installments.length === 0) {
              return [];
            }
            const active = getActiveInstallments(trip);
            const activeDates = active.length > 0 ? active.map(i => i.date) : [getTodayBrFormat()];
            return activeDates.slice(0, installmentCount);
          })()
        })
      });

      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Erro ao processar pagamento no Asaas');
      }

      setPaymentResult(data);
      if (data.invoiceUrl) {
        window.open(data.invoiceUrl, '_blank');
      }
    } catch (err: any) {
      console.error(err);
      alert('Erro ao processar pagamento: ' + err.message);
    }
    setIsProcessing(false);
  };

  const handleDownload = async () => {
    if (!trip || !registration) {
      alert('Contrato não encontrado. Por favor, tente novamente.');
      return;
    }
    setIsGenerating(true);
    try {
      await generateInfinitePDF(trip, registration);
    } catch (err) {
      console.error(err);
      alert('Erro ao gerar o PDF. Tente novamente em instantes.');
    }
    setIsGenerating(false);
  };

  const handleNewRegistration = () => {
    if (trip) {
      const studentClass = registration?.student?.class || 'Não informada';
      const message = `Olá, já preenchi um formulário, mas tenho mais um filho. Viagem: ${trip.title}, Turma/Sala: ${studentClass}, Data: ${trip.date}, Escola: ${trip.school}`;
      const encodedMessage = encodeURIComponent(message);
      window.open(`https://wa.me/5519997474575?text=${encodedMessage}`, '_blank');
    } else {
      window.location.href = `#/contract/${tripId}`;
      window.location.reload();
    }
  };

  return (
    <div className="min-h-screen bg-[#134a22] flex items-center justify-center p-4">
      <div className="bg-white rounded-[2.5rem] p-8 md:p-12 w-full max-w-xl shadow-2xl flex flex-col items-center text-center">
        <div className="w-20 h-20 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mb-6">
          <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"/></svg>
        </div>
        
        <h1 className="text-3xl font-black text-gray-800 mb-4 uppercase">Contrato Recebido!</h1>
        <p className="text-gray-400 font-medium mb-12 leading-relaxed">
          Os dados do aluno <span className="text-[#134a22] font-black">{studentName}</span> foram registrados com sucesso. 
          Você já pode realizar o pagamento e baixar sua cópia.
        </p>

        <div className="w-full">
          {!paymentResult ? (
            <div className="bg-emerald-50/50 p-8 rounded-[2rem] border border-emerald-100 flex flex-col items-center gap-4">
               <h3 className="text-[#134a22] font-black uppercase text-sm tracking-widest">Pagamento Seguro</h3>
               <p className="text-[12px] text-[#134a22] font-black uppercase tracking-tight">
                 Valor da Viagem: R$ {trip?.totalPrice?.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
               </p>
               
               {showPaymentOptions ? (
                 <div className="w-full space-y-4 animate-in fade-in slide-in-from-top-4 duration-300">
                    <div className="w-full text-left">
                       <label className="text-[10px] font-black text-[#134a22] uppercase ml-1">Número de Parcelas:</label>
                       <select 
                         value={installmentCount}
                         onChange={(e) => setInstallmentCount(Number(e.target.value))}
                         className="w-full mt-1 bg-white border-2 border-emerald-100 rounded-xl px-4 py-3 font-bold text-[#134a22] focus:outline-none focus:border-[#134a22] transition-colors"
                       >
                         {Array.from({ length: trip ? getMaximumAllowedInstallments(trip) : 1 }, (_, i) => i + 1).map(n => (
                           <option key={n} value={n}>
                             {n}x de R$ {(trip?.totalPrice ? trip.totalPrice / n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                           </option>
                         ))}
                       </select>
                    </div>

                    <p className="text-[10px] text-gray-400 font-medium uppercase text-center mt-2 px-4">
                      Escolha PIX ou Boleto na próxima tela. Sem Cartão de Crédito.
                    </p>

                    <button 
                      onClick={handlePay}
                      disabled={isProcessing}
                      className="w-full bg-[#134a22] text-white py-4 rounded-2xl font-black text-lg hover:bg-[#0e371a] shadow-lg shadow-emerald-900/10 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isProcessing ? (
                        <>
                          <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          PROCESSANDO...
                        </>
                      ) : (
                        <>
                          GERAR PAGAMENTO
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>
                        </>
                      )}
                    </button>
                    
                    <button 
                      onClick={() => setShowPaymentOptions(false)}
                      disabled={isProcessing}
                      className="w-full text-[#134a22] font-black text-[10px] uppercase hover:underline"
                    >
                      Voltar
                    </button>
                 </div>
               ) : (
                 <button 
                   onClick={() => setShowPaymentOptions(true)}
                   className="w-full bg-[#134a22] text-white py-5 rounded-2xl font-black text-lg hover:bg-[#0e371a] shadow-lg shadow-emerald-900/10 transition-all flex items-center justify-center gap-2"
                 >
                   PAGAR AGORA
                   <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>
                 </button>
               )}
            </div>
          ) : (
            <div className="bg-white p-6 rounded-[2rem] border-2 border-[#134a22] flex flex-col items-center gap-6 shadow-xl animate-in fade-in zoom-in duration-500">
               <h3 className="text-[#134a22] font-black uppercase text-lg tracking-tight">Pagamento Gerado!</h3>
               
               {paymentResult.pix && (
                 <div className="flex flex-col items-center gap-4 w-full">
                    <div className="bg-gray-100 p-2 rounded-2xl border-2 border-dashed border-gray-200">
                      <img src={`data:image/png;base64,${paymentResult.pix.encodedImage}`} alt="PIX QR Code" className="w-48 h-48 rounded-xl mx-auto" />
                    </div>
                    <button 
                      onClick={() => {
                        if (paymentResult.pix?.payload) {
                          navigator.clipboard.writeText(paymentResult.pix.payload);
                          alert('Código PIX copiado!');
                        }
                      }}
                      className="bg-emerald-50 text-[#134a22] px-4 py-2 rounded-lg text-[10px] font-black uppercase hover:bg-emerald-100 transition-colors"
                    >
                      Copiar Código PIX (Copia e Cola)
                    </button>
                 </div>
               )}

               <div className="w-full grid grid-cols-1 gap-3">
                 <a 
                   href={paymentResult.invoiceUrl} 
                   target="_blank" 
                   rel="noopener noreferrer"
                   className="bg-[#134a22] text-white py-5 rounded-2xl font-black text-xs uppercase text-center flex items-center justify-center gap-2 hover:bg-[#0e371a] transition-colors shadow-lg"
                 >
                   IR PARA O SITE DO ASAAS
                   <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                 </a>
                 <a 
                   href={paymentResult.bankSlipUrl || paymentResult.invoiceUrl} 
                   target="_blank" 
                   rel="noopener noreferrer"
                   className="bg-gray-100 text-[#134a22] py-4 rounded-xl font-black text-[10px] uppercase text-center flex items-center justify-center gap-2 hover:bg-gray-200 transition-colors"
                 >
                   {paymentResult.bankSlipUrl ? 'BAIXAR BOLETO (PDF)' : 'OUTRAS FORMAS'}
                 </a>
               </div>

               <p className="text-[10px] text-gray-400 font-medium text-center italic leading-tight px-4">
                 Sua vaga será confirmada automaticamente em nosso sistema após a compensação do pagamento.
               </p>
            </div>
          )}

          <div className="bg-amber-50 p-6 rounded-[2rem] border border-amber-100">
             <p className="text-[10px] font-black text-amber-800 uppercase leading-relaxed tracking-tighter">ATENÇÃO: ANTES DE CADASTRAR O PRÓXIMO ALUNO, CONCLUA O PAGAMENTO DESTE CONTRATO PARA GARANTIR A VAGA.</p>
          </div>

          <button 
            onClick={handleNewRegistration}
            className="w-full bg-slate-800 text-white py-5 rounded-2xl font-black text-xs uppercase hover:bg-slate-900 transition-colors shadow-lg"
          >
            TENHO MAIS UM FILHO
          </button>

          <button 
            onClick={handleDownload}
            disabled={isGenerating}
            className={`w-full bg-gray-100 text-[#134a22] py-5 rounded-2xl font-black text-sm uppercase hover:bg-gray-200 transition-all flex items-center justify-center gap-3 border-2 border-dashed border-gray-300 ${isGenerating ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isGenerating ? (
              <>
                <svg className="animate-spin h-5 w-5 text-[#134a22]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                GERANDO CONTRATO...
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                BAIXAR CÓPIA DO CONTRATO (PDF)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ContractSuccess;
