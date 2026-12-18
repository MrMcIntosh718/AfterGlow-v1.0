import React, { useState } from 'react';
<<<<<<< Updated upstream
import { DollarSign, Plus, Trash2, ArrowRight, CheckCircle2, PieChart, Users, Receipt, Gauge } from 'lucide-react';
=======
import { Plus, Trash2, ArrowRight, CheckCircle2, Receipt } from 'lucide-react';
>>>>>>> Stashed changes
import { EventItinerary, ExpenseItem } from '../types';
import { calculateSettlements, createId } from '../shared/eventUtils';

interface GroupExpensesViewProps {
  itineraries: EventItinerary[];
  setItineraries: React.Dispatch<React.SetStateAction<EventItinerary[]>>;
}

export const GroupExpensesView: React.FC<GroupExpensesViewProps> = ({
  itineraries,
  setItineraries,
}) => {
  const [activePlanIdx, setActivePlanIdx] = useState(0);
  const safePlanIdx = activePlanIdx < itineraries.length ? activePlanIdx : 0;
  const activePlan = itineraries[safePlanIdx];

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [payerId, setPayerId] = useState('');
  const [category, setCategory] = useState<ExpenseItem['category']>('Tickets');
  const [selectedSplitIds, setSelectedSplitIds] = useState<string[] | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  if (!activePlan) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center text-slate-400">
        <Receipt className="w-12 h-12 mx-auto text-rose-400 mb-3" />
        <p>No active itinerary found. Create or add an event to track split expenses.</p>
      </div>
    );
  }

  // Ensure default payer belongs to the active plan's crew
  const defaultPayerId = activePlan.crew.some((m) => m.id === payerId)
    ? payerId
    : (activePlan.crew[0]?.id ?? '');

  const crewIds = activePlan.crew.map((c) => c.id);
  const effectiveSplitIds = selectedSplitIds
    ? selectedSplitIds.filter((id) => crewIds.includes(id))
    : crewIds;

  // Calculate totals and settlement balances
  const totalSpent = activePlan.expenses.reduce((sum, item) => sum + item.amount, 0);
<<<<<<< Updated upstream
  const perPersonSpent = activePlan.crew.length ? totalSpent / activePlan.crew.length : totalSpent;
  const perPersonBudget = activePlan.perPersonBudget || 0;
  const budgetProgress = perPersonBudget > 0 ? Math.min(100, (perPersonSpent / perPersonBudget) * 100) : 0;

  const updatePerPersonBudget = (value: string) => {
    const parsed = Number.parseFloat(value);
    setItineraries((prev) => prev.map((plan, idx) => idx === activePlanIdx
      ? { ...plan, perPersonBudget: Number.isFinite(parsed) && parsed > 0 ? parsed : undefined }
      : plan));
  };
=======
  const settlements = calculateSettlements(activePlan.crew, activePlan.expenses);
>>>>>>> Stashed changes

  const toggleSplitMember = (memberId: string) => {
    const base = effectiveSplitIds;
    if (base.includes(memberId)) {
      if (base.length <= 1) return; // Require at least one member in the split
      setSelectedSplitIds(base.filter((id) => id !== memberId));
    } else {
      setSelectedSplitIds([...base, memberId]);
    }
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = parseFloat(amount);
    if (!title.trim() || isNaN(numAmt) || numAmt <= 0 || effectiveSplitIds.length === 0) return;

    const newExpense: ExpenseItem = {
      id: createId('exp'),
      title: title.trim(),
      amount: numAmt,
      payerId: defaultPayerId,
      category,
      splitAmongIds: effectiveSplitIds,
    };

    setItineraries((prev) =>
      prev.map((plan, idx) =>
        idx === safePlanIdx
          ? { ...plan, expenses: [...plan.expenses, newExpense] }
          : plan
      )
    );

    setTitle('');
    setAmount('');
    setSelectedSplitIds(null);
  };

  const handleDeleteExpense = (id: string) => {
    setItineraries((prev) =>
      prev.map((plan, idx) =>
        idx === safePlanIdx
          ? { ...plan, expenses: plan.expenses.filter((e) => e.id !== id) }
          : plan
      )
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-500/10 text-rose-400 border border-rose-500/20">
              Group Budget & Fair Split
            </span>
            <span className="text-xs text-slate-400">Zero awkward math at 3 AM</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display mt-1">
            Split & Budget Calculator
          </h1>
        </div>

        {/* Switch plan */}
        {itineraries.length > 1 && (
          <div className="flex gap-2">
            {itineraries.map((p, i) => (
              <button
                key={p.id}
                onClick={() => {
                  setActivePlanIdx(i);
                  setPayerId('');
                  setSelectedSplitIds(null);
                  setCopiedNotice(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  safePlanIdx === i
                    ? 'bg-rose-500 text-white border-rose-400'
                    : 'bg-slate-900 text-slate-300 border-slate-800'
                }`}
              >
                {p.eventTitle}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Top 3 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Group Spend</p>
          <p className="text-2xl sm:text-3xl font-bold font-display text-white">${totalSpent.toFixed(2)}</p>
          <p className="text-[11px] text-slate-500">Across {activePlan.expenses.length} shared expenses</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Per Person Average</p>
          <p className="text-2xl sm:text-3xl font-bold font-display text-amber-400">
            ${(activePlan.crew.length ? totalSpent / activePlan.crew.length : 0).toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500">Split among {activePlan.crew.length} crew members</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Open Transfers</p>
          <p className="text-2xl sm:text-3xl font-bold font-display text-emerald-400">
            {settlements.length} Transfers
          </p>
          <p className="text-[11px] text-slate-500">Auto-balanced settlement paths</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
          <label htmlFor="per-person-budget" className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider"><Gauge className="h-4 w-4 text-rose-400" /> Budget Guard / Person</label>
          <div className="flex items-center gap-2">
            <span className="text-lg text-slate-400">$</span>
            <input id="per-person-budget" type="number" min="1" step="5" value={perPersonBudget || ''} onChange={(e) => updatePerPersonBudget(e.target.value)} placeholder="Set a cap" className="w-full min-w-0 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-sm text-white placeholder:text-slate-500 focus:border-rose-500 focus:outline-none" />
          </div>
          {perPersonBudget > 0 ? <>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className={`h-full rounded-full ${budgetProgress >= 100 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${budgetProgress}%` }} /></div>
            <p className="text-[11px] text-slate-400">${perPersonSpent.toFixed(2)} logged per person · {perPersonSpent > perPersonBudget ? `${(perPersonSpent - perPersonBudget).toFixed(2)} over cap` : `${(perPersonBudget - perPersonSpent).toFixed(2)} left`}</p>
          </> : <p className="text-[11px] text-slate-500">Tracks recorded shared expenses only.</p>}
        </div>
      </div>

      {/* Main Grid: Add & List Expenses / Settlement Paths */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left 2 Cols: Add & Expense List */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Add Expense Form */}
          <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
              <Plus className="w-4 h-4 text-rose-400" />
              Record An Expense
            </h3>

            <form onSubmit={handleAddExpense} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Expense Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. VIP Tickets (SeatGeek), Uber XL, Tequila round"
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-rose-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-rose-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Paid By</label>
                  <select
                    value={defaultPayerId}
                    onChange={(e) => setPayerId(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-rose-500"
                  >
                    {activePlan.crew.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} {member.status === 'host' ? '(Host)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as any)}
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-rose-500"
                  >
                    <option value="Tickets">Tickets & Entry</option>
                    <option value="Rideshare">Uber / Lyft / Rideshare</option>
                    <option value="Drinks / Food">Drinks, Bars & Food</option>
                    <option value="Hotel">Hotel / Airbnb</option>
                    <option value="Other">Other Nightlife Gear</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-400">Split Among ({effectiveSplitIds.length}/{activePlan.crew.length})</label>
                  <button
                    type="button"
                    onClick={() => setSelectedSplitIds(null)}
                    className="text-[11px] text-rose-400 hover:text-rose-300 font-semibold"
                  >
                    Select All
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activePlan.crew.map((member) => {
                    const included = effectiveSplitIds.includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => toggleSplitMember(member.id)}
                        aria-pressed={included}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${
                          included
                            ? 'bg-rose-500/20 text-rose-200 border-rose-500/50'
                            : 'bg-slate-800/70 text-slate-400 border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        {member.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-400">
                  Splitting evenly across <b>{effectiveSplitIds.length} selected</b>
                </span>
                <button
                  type="submit"
                  className="px-5 py-2 bg-gradient-to-r from-rose-500 to-amber-500 hover:brightness-110 active:scale-95 text-white text-xs sm:text-sm font-bold rounded-xl shadow-lg shadow-rose-500/25 transition-all"
                >
                  Add Expense
                </button>
              </div>
            </form>
          </div>

          {/* Expense History Table */}
          <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">
              Expense Log ({activePlan.expenses.length})
            </h3>

            {activePlan.expenses.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No expenses added yet.</p>
            ) : (
              <div className="space-y-2.5">
                {activePlan.expenses.map((item) => {
                  const payer = activePlan.crew.find((c) => c.id === item.payerId)?.name || 'Crew Member';
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-4 text-xs sm:text-sm"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{item.title}</span>
                          <span className="px-2 py-0.2 rounded text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                            {item.category}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          Paid by <b className="text-rose-400">{payer}</b> • Split among {item.splitAmongIds.length || activePlan.crew.length}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-base font-bold font-display text-white">
                          ${item.amount.toFixed(2)}
                        </span>
                        <button
                          onClick={() => handleDeleteExpense(item.id)}
                          className="text-slate-500 hover:text-rose-400 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

        </div>

        {/* Right 1 Col: Who Owes Who Settlement */}
        <div className="space-y-6">
          <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-5">
            <div>
              <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                Algorithmically Optimized
              </span>
              <h3 className="text-base font-bold text-white font-display mt-2">
                Settlement Transfers
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Minimal transactions required to settle all debts in full:
              </p>
            </div>

            {settlements.length === 0 ? (
              <div className="p-6 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                <p className="text-xs font-semibold text-emerald-300">All Balances Settled Evenly!</p>
                <p className="text-[11px] text-slate-400">No pending transfers needed.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {settlements.map((s, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 text-rose-300 font-semibold">
                        <span>{s.from}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                        <span className="text-emerald-300">{s.to}</span>
                      </div>
                      <span className="font-bold font-display text-white text-sm">
                        ${s.amount.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pt-1 border-t border-slate-800/60">
                      <span className="text-[10px] text-slate-500">Venmo / Zelle / Cash App</span>
                      <button
                        onClick={() => {
                          const msg = `Hey ${s.from}, you owe ${s.to} $${s.amount.toFixed(2)} for ${activePlan.eventTitle} on AfterGlow!`;
                          navigator.clipboard?.writeText(msg).catch(() => {});
                          setCopiedNotice(`Copied payment request for ${s.from} ($${s.amount.toFixed(2)})`);
                          setTimeout(() => setCopiedNotice(null), 3000);
                        }}
                        className="text-[10px] font-semibold text-rose-400 hover:text-rose-300"
                      >
                        Request Payment
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {copiedNotice && (
              <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
                {copiedNotice}
              </p>
            )}
          </div>
        </div>

      </div>

    </div>
  );
};
