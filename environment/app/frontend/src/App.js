import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

export default function App() {
  const [data, setData] = useState({ employees: [], shifts: [] });
  const [form, setForm] = useState({ role: '', hours: '', rate: '' });
  const [claimSelect, setClaimSelect] = useState({});
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    setData(await api.getData());
  }, []);

  useEffect(() => {
    fetchData().catch((e) => setError(e.message));
  }, [fetchData]);

  async function handlePublishShift(e) {
    e.preventDefault();
    setError('');
    try {
      await api.publishShift(form.role, form.hours, form.rate);
      setForm({ role: '', hours: '', rate: '' });
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteShift(id) {
    setError('');
    try {
      await api.deleteShift(id);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleClaimShift(id) {
    setError('');
    const empId = claimSelect[id];
    if (!empId) return;
    try {
      await api.claimShift(id, empId);
      setClaimSelect((prev) => ({ ...prev, [id]: '' }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDropShift(id) {
    setError('');
    try {
      await api.dropShift(id);
      await fetchData();
    } catch (err) {
      setError(err.message);
    }
  }

  const openShifts = data.shifts.filter((s) => !s.assignedTo || s.dropped);
  const assignedShifts = data.shifts.filter((s) => s.assignedTo && !s.dropped);

  return (
    <div className="container">
      <h1 className="main-header">ShiftSync Manager</h1>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <div className="panel">
        <h2>Publish New Shift</h2>
        <form onSubmit={handlePublishShift}>
          <input
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            placeholder="Role (e.g. Cashier)"
            required
            style={{ width: '200px' }}
          />
          <input
            value={form.hours}
            onChange={(e) => setForm({ ...form, hours: e.target.value })}
            type="number"
            placeholder="Hours"
            required
            style={{ width: '90px' }}
          />
          <input
            value={form.rate}
            onChange={(e) => setForm({ ...form, rate: e.target.value })}
            type="number"
            step="0.01"
            placeholder="Rate ($/hr)"
            required
            style={{ width: '120px' }}
          />
          <button type="submit" data-testid="publish-btn">
            Publish Shift
          </button>
        </form>
      </div>

      <div className="panel">
        <h2>Team Roster</h2>
        {data.employees.map((emp) => (
          <div key={emp.id} className="emp-row" data-testid={`emp-${emp.id}`}>
            <strong>{emp.name}</strong>
            <div>
              <span data-testid={`hours-${emp.id}`} style={{ marginRight: '20px' }}>
                Weekly Hours: {emp.totalHours} / 40
              </span>
              <span data-testid={`pay-${emp.id}`}>Estimated Pay: ${emp.totalPay.toFixed(2)}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="panel">
        <h2 data-testid="open-count">Open Shifts: {openShifts.length}</h2>
        {openShifts.map((shift) => (
          <div key={shift.id} className="shift-card" data-testid={`shift-${shift.id}`}>
            <div className="header-row">
              <strong>{shift.role}</strong>
              <div>
                <span style={{ marginRight: '15px' }}>
                  {shift.hours} hrs @ ${shift.rate.toFixed(2)}/hr
                </span>
                <button
                  className="btn-small btn-danger"
                  onClick={() => handleDeleteShift(shift.id)}
                  data-testid={`del-shift-${shift.id}`}
                >
                  Delete
                </button>
              </div>
            </div>
            <div style={{ marginTop: '10px' }}>
              <select
                value={claimSelect[shift.id] || ''}
                onChange={(e) => setClaimSelect({ ...claimSelect, [shift.id]: e.target.value })}
              >
                <option value="">Select Employee...</option>
                {data.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
              <button className="btn-small" onClick={() => handleClaimShift(shift.id)} data-testid={`claim-${shift.id}`}>
                Assign
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="panel">
        <h2>Assigned Shifts</h2>
        {assignedShifts.map((shift) => {
          const emp = data.employees.find((e) => e.id === shift.assignedTo);
          return (
            <div key={shift.id} className="shift-card" data-testid={`assigned-${shift.id}`}>
              <div>
                <strong>{shift.role}</strong> - {shift.hours} hrs
              </div>
              <div style={{ marginTop: '5px', color: '#4a5568' }}>Assigned to: {emp?.name}</div>
              <button className="drop-btn" onClick={() => handleDropShift(shift.id)} data-testid={`drop-${shift.id}`}>
                Drop
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
