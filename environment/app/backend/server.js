const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// In-memory data store. Kept intentionally simple since the app only
// needs to survive a single server process lifetime for this exercise.
// The roster is small and fixed, matching the two-person team this app
// is modeled on.
let employees = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' }
];
let shifts = [];
let nextShiftId = 1;

function findShift(id) {
  return shifts.find((s) => s.id === id) || null;
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/data', (req, res) => {
  const activeShifts = shifts.filter((s) => !s.deleted);

  const enrichedEmployees = employees.map((emp) => {
    let totalHours = 0;
    let totalPay = 0;
    activeShifts.forEach((shift) => {
      if (shift.assignedTo === emp.id) {
        totalHours += shift.hours;
        totalPay += Math.floor(shift.hours * shift.rate * 100) / 100;
      }
    });
    return { ...emp, totalHours, totalPay: Math.round(totalPay * 100) / 100 };
  });

  res.json({ employees: enrichedEmployees, shifts: activeShifts });
});

app.post('/api/shifts', (req, res) => {
  const role = typeof req.body.role === 'string' ? req.body.role.trim() : '';
  const hours = Number(req.body.hours);
  const rate = Number(req.body.rate);
  if (!role || !Number.isFinite(hours) || hours <= 0 || !Number.isFinite(rate) || rate < 0) {
    return res.status(400).json({ error: 'role, positive hours, and a non-negative rate are required' });
  }
  const newShift = {
    id: nextShiftId++,
    role,
    hours,
    rate,
    assignedTo: null,
    dropped: false,
    deleted: false
  };
  shifts.push(newShift);
  res.status(201).json(newShift);
});

app.delete('/api/shifts/:id', (req, res) => {
  const id = req.params.id;
  const shift = findShift(id);
  if (!shift) {
    return res.status(404).json({ error: `no shift with id ${id}` });
  }
  shift.deleted = true;
  res.status(200).json({ deleted: true, id });
});

app.post('/api/shifts/:id/claim', (req, res) => {
  const shiftId = Number(req.params.id);
  const empId = Number(req.body.empId);
  const shift = findShift(shiftId);
  if (!shift || shift.deleted) {
    return res.status(404).json({ error: `no shift with id ${shiftId}` });
  }
  if (!employees.find((e) => e.id === empId)) {
    return res.status(400).json({ error: 'empId must reference an existing employee' });
  }

  let currentHours = 0;
  shifts.forEach((s) => {
    if (s.assignedTo === empId && !s.dropped && !s.deleted) {
      currentHours += s.hours;
    }
  });

  if (currentHours + shift.hours >= 40) {
    return res.status(400).json({ error: 'this would exceed the 40-hour weekly limit' });
  }

  shift.assignedTo = empId;
  shift.dropped = false;
  res.status(200).json(shift);
});

app.post('/api/shifts/:id/drop', (req, res) => {
  const id = Number(req.params.id);
  const shift = findShift(id);
  if (!shift) {
    return res.status(404).json({ error: `no shift with id ${id}` });
  }
  shift.dropped = true;
  res.status(200).json({ dropped: true, id });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`ShiftSync backend listening on port ${PORT}`);
});

module.exports = app;
