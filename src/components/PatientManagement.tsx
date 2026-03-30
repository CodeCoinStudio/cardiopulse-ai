import React, { useState, useEffect } from 'react';
import { UserPlus, Users, Search, AlertCircle, CheckCircle2, User } from 'lucide-react';
import { motion } from 'motion/react';

interface Patient {
  id: number;
  name: string;
  age: number;
  gender: string;
}

interface PatientManagementProps {
  onSelectPatient: (patient: Patient) => void;
  selectedPatient: Patient | null;
}

export const PatientManagement: React.FC<PatientManagementProps> = ({ onSelectPatient, selectedPatient }) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Male');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);

  const fetchPatients = async () => {
    try {
      const res = await fetch('/api/patients');
      if (res.status === 401) {
        localStorage.removeItem('user');
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch patients');
      setPatients(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPatients();
  }, []);

  const registerPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/patients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, age: parseInt(age), gender }),
      });
      if (res.status === 401) {
        localStorage.removeItem('user');
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to register patient');
      setName('');
      setAge('');
      setIsRegistering(false);
      fetchPatients();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-indigo-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Users className="w-6 h-6 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight">Patient Management</h2>
            <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">Registry & Selection</p>
          </div>
        </div>
        <button 
          onClick={() => setIsRegistering(!isRegistering)}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition-all shadow-lg shadow-emerald-500/10"
        >
          <UserPlus className="w-3 h-3" />
          {isRegistering ? 'Cancel' : 'Register Patient'}
        </button>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-xl flex items-center gap-3 text-red-400 text-sm mb-4">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {isRegistering && (
        <motion.form 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={registerPatient}
          className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-1 block">Full Name</label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 transition-colors"
                required
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-1 block">Age</label>
              <input 
                type="number" 
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 transition-colors"
                required
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-1 block">Gender</label>
              <select 
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-emerald-500 transition-colors"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
          <button 
            type="submit"
            className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-2 rounded-xl transition-all shadow-lg shadow-emerald-500/10"
          >
            Confirm Registration
          </button>
        </motion.form>
      )}

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-zinc-800 bg-zinc-900/50 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-300">Registered Patients</h3>
          <div className="relative">
            <Search className="w-3 h-3 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input 
              type="text" 
              placeholder="Search patients..."
              className="bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1 text-xs text-white focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>
        </div>
        <div className="divide-y divide-zinc-800">
          {loading ? (
            <div className="p-8 text-center text-zinc-500 text-sm font-mono animate-pulse">Loading patients...</div>
          ) : patients.length === 0 ? (
            <div className="p-8 text-center text-zinc-500 text-sm font-mono italic">No patients registered in the system</div>
          ) : (
            patients.map((patient) => (
              <motion.div 
                key={patient.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onClick={() => onSelectPatient(patient)}
                className={`p-4 flex items-center justify-between cursor-pointer transition-colors ${
                  selectedPatient?.id === patient.id ? 'bg-emerald-500/10' : 'hover:bg-zinc-950/50'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold ${
                    selectedPatient?.id === patient.id ? 'bg-emerald-500 text-white' : 'bg-zinc-800 text-zinc-400'
                  }`}>
                    {selectedPatient?.id === patient.id ? <CheckCircle2 className="w-5 h-5" /> : <User className="w-5 h-5" />}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-zinc-100">{patient.name}</p>
                    <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">
                      {patient.age} years • {patient.gender}
                    </p>
                  </div>
                </div>
                {selectedPatient?.id === patient.id && (
                  <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">Selected</span>
                )}
              </motion.div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
