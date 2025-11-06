const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');
const PDFDocument = require('pdfkit');

const app = express();
const PORT = 5001; // Changed to 5001 for backend

// Data file paths
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const ADMINS_FILE = path.join(DATA_DIR, 'admins.json');
const DOCTORS_FILE = path.join(DATA_DIR, 'doctors.json');
const APPOINTMENTS_FILE = path.join(DATA_DIR, 'appointments.json');

// Initialize data files if they don't exist
async function initializeDataFiles() {
    try {
        // Create data directory
        await fs.mkdir(DATA_DIR, { recursive: true });
        
        // Create sessions directory
        const SESSIONS_DIR = path.join(__dirname, 'sessions');
        await fs.mkdir(SESSIONS_DIR, { recursive: true });
        
        const files = [
            { path: USERS_FILE, default: [] },
            { path: ADMINS_FILE, default: [] },
            { path: DOCTORS_FILE, default: [] },
            { path: APPOINTMENTS_FILE, default: [] }
        ];
        
        for (const file of files) {
            try {
                await fs.access(file.path);
            } catch {
                await fs.writeFile(file.path, JSON.stringify(file.default, null, 2));
            }
        }
    } catch (error) {
        console.error('Error initializing data files:', error);
    }
}

// Helper functions for file operations
async function readData(filePath) {
    try {
        const data = await fs.readFile(filePath, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error(`Error reading ${filePath}:`, error);
        return [];
    }
}

async function writeData(filePath, data) {
    try {
        await fs.writeFile(filePath, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error(`Error writing ${filePath}:`, error);
        return false;
    }
}

// Initialize data files on startup
initializeDataFiles();

// Middleware
app.use(cors({
    origin: 'http://localhost:5001',
    credentials: true
}));
app.use(express.static('public'));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(session({
    store: new FileStore({ 
        path: path.join(__dirname, 'sessions'),
        logFn: () => {} // Suppress log messages
    }),
    secret: 'doctor_appointment_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: false, // For development only; set true with HTTPS
        maxAge: 1000 * 60 * 60 * 24 * 7 // 1 week
    }
}));

// Routes

// Root route to serve frontend index.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Admin registration
app.post('/admin/register', async (req, res) => {
    const { username, email, password } = req.body;
    
    try {
        // Read existing admins
        const admins = await readData(ADMINS_FILE);
        
        // Check if admin already exists
        const existingAdmin = admins.find(admin => admin.username === username);
        if (existingAdmin) {
            return res.status(400).json({ message: 'Admin username already exists' });
        }
        
        // Add new admin
        admins.push({ username, email, password });
        await writeData(ADMINS_FILE, admins);
        
        res.json({ message: 'Admin registered successfully' });
    } catch (error) {
        console.error('Admin registration error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// User registration
app.post('/user/register', async (req, res) => {
    const { username, email, password } = req.body;
    
    try {
        // Read existing users
        const users = await readData(USERS_FILE);
        
        // Check if user already exists
        const existingUser = users.find(user => user.username === username);
        if (existingUser) {
            return res.status(400).json({ message: 'User username already exists' });
        }
        
        // Add new user
        users.push({ username, email, password });
        await writeData(USERS_FILE, users);
        
        res.json({ message: 'User registered successfully' });
    } catch (error) {
        console.error('User registration error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Admin login
app.post('/admin/login', async (req, res) => {
    const { username, password } = req.body;
    
    try {
        // Read admins
        const admins = await readData(ADMINS_FILE);
        
        // Find admin
        const admin = admins.find(a => a.username === username && a.password === password);
        if (!admin) {
            return res.status(401).json({ message: 'Invalid admin credentials' });
        }
        
        req.session.admin = admin;
        res.redirect('/admin_dashboard');
    } catch (error) {
        console.error('Admin login error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// User login
app.post('/user/login', async (req, res) => {
    const { username, password } = req.body;
    
    try {
        // Read users
        const users = await readData(USERS_FILE);
        
        // Find user
        const user = users.find(u => u.username === username && u.password === password);
        if (!user) {
            return res.status(401).json({ message: 'Invalid user credentials' });
        }
        
        req.session.user = user;
        res.redirect('/user_dashboard.html');
    } catch (error) {
        console.error('User login error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Middleware to check admin auth
function adminAuth(req, res, next) {
    if (req.session?.admin) {
        next();
    } else {
        res.redirect('/admin_login.html');
    }
}

// Middleware to check user auth
function userAuth(req, res, next) {
    if (req.session?.user) {
        next();
    } else {
        res.status(401).json({ message: 'Unauthorized: User login required' });
    }
}

// Get doctors (admin only)
app.get('/admin/doctors', adminAuth, async (req, res) => {
    try {
        const doctors = await readData(DOCTORS_FILE);
        res.json(doctors);
    } catch (error) {
        console.error('Error fetching doctors:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Add doctor (admin only)
app.post('/admin/doctors', adminAuth, async (req, res) => {
    const { name, specialty, contact } = req.body;
    
    try {
        const doctors = await readData(DOCTORS_FILE);
        
        // Generate new ID
        const newId = doctors.length > 0 ? Math.max(...doctors.map(d => d.id)) + 1 : 1;
        
        // Add new doctor
        doctors.push({ id: newId, name, specialty, contact });
        await writeData(DOCTORS_FILE, doctors);
        
        res.json({ 
            message: 'Doctor added successfully',
            id: newId
        });
    } catch (error) {
        console.error('Error adding doctor:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Delete doctor (admin only)
app.delete('/admin/doctors/:id', adminAuth, async (req, res) => {
    const doctorId = parseInt(req.params.id);
    
    try {
        const doctors = await readData(DOCTORS_FILE);
        const index = doctors.findIndex(doctor => doctor.id === doctorId);
        
        if (index === -1) {
            return res.status(404).json({ message: 'Doctor not found' });
        }
        
        doctors.splice(index, 1);
        await writeData(DOCTORS_FILE, doctors);
        
        res.json({ message: 'Doctor deleted successfully' });
    } catch (error) {
        console.error('Error deleting doctor:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Delete appointment (admin only)
app.delete('/admin/appointments/:id', adminAuth, async (req, res) => {
    const appointmentId = parseInt(req.params.id);
    
    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        const index = appointments.findIndex(appointment => appointment.id === appointmentId);
        
        if (index === -1) {
            return res.status(404).json({ message: 'Appointment not found' });
        }
        
        appointments.splice(index, 1);
        await writeData(APPOINTMENTS_FILE, appointments);
        
        res.json({ message: 'Appointment deleted successfully' });
    } catch (error) {
        console.error('Error deleting appointment:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Book appointment (user only)
app.post('/user/appointments', userAuth, async (req, res) => {
    const { doctorId, date, time, reason } = req.body;
    const username = req.session?.user?.username;
    
    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        
        // Generate new ID
        const newId = appointments.length > 0 ? Math.max(...appointments.map(a => a.id)) + 1 : 1;
        
        // Add new appointment
        appointments.push({
            id: newId,
            user: username,
            doctorId: parseInt(doctorId), // Ensure doctorId is an integer
            date,
            time,
            reason
        });
        
        await writeData(APPOINTMENTS_FILE, appointments);
        
        res.json({ 
            message: 'Appointment booked successfully',
            id: newId
        });
    } catch (error) {
        console.error('Error booking appointment:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Generate appointment letter PDF and download
app.get('/user/appointments/:id/download', userAuth, async (req, res) => {
    const appointmentId = parseInt(req.params.id);
    const username = req.session?.user?.username;

    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        const doctors = await readData(DOCTORS_FILE);
        const appointment = appointments.find(a => a.id === appointmentId && a.user === username);

        if (!appointment) {
            return res.status(404).json({ message: 'Appointment not found' });
        }

        const doctor = doctors.find(d => d.id === appointment.doctorId);

        // Create PDF document with custom size and margins
        const doc = new PDFDocument({
            size: 'A4',
            margin: 50
        });
        let filename = `Appointment_Letter_${appointment.id}.pdf`;
        // Remove spaces from filename
        filename = encodeURIComponent(filename);

        // Set response headers
        res.setHeader('Content-disposition', 'attachment; filename="' + filename + '"');
        res.setHeader('Content-type', 'application/pdf');

        // Pipe PDF to response
        doc.pipe(res);

        // Add decorative border
        doc.rect(20, 20, doc.page.width - 40, doc.page.height - 40)
           .lineWidth(2)
           .strokeOpacity(0.2)
           .stroke('#d32f2f');

        // Add content to PDF
        const pageWidth = doc.page.width;
        const margin = 50;
        const contentWidth = pageWidth - 2 * margin;

        // Add header with logo
        const logoPath = path.join(__dirname, 'public', 'dhanvanthari_logo.png');
        try {
            if (await fs.access(logoPath).then(() => true).catch(() => false)) {
                doc.image(logoPath, pageWidth / 2 - 25, 40, { width: 50, height: 50 });
            } else {
                console.error('Logo image file not found at path:', logoPath);
            }
        } catch (err) {
            console.error('Error loading logo image:', err);
        }

        // Add hospital name header
        doc.font('Helvetica-Bold')
           .fontSize(24)
           .fillColor('#d32f2f')
           .text('Dhanvanthari Health Care', margin, 100, {
               width: contentWidth,
               align: 'center'
           });

        // Add hospital address
        doc.font('Helvetica')
           .fontSize(12)
           .fillColor('black')
           .text('123 Health St, Wellness City, Country', margin, 130, {
               width: contentWidth,
               align: 'center'
           });

        // Add decorative line under header
        doc.moveTo(margin, 155)
           .lineTo(pageWidth - margin, 155)
           .lineWidth(3)
           .strokeColor('#007bff')
           .stroke();

        // Add appointment letter title in a bordered box
        const titleBoxY = 170;
        doc.rect(margin, titleBoxY, contentWidth, 40)
           .fillAndStroke('#f8f9fa', '#007bff');
        
        doc.font('Helvetica-Bold')
           .fontSize(18)
           .fillColor('#007bff')
           .text('APPOINTMENT LETTER', margin, titleBoxY + 12, {
               width: contentWidth,
               align: 'center'
           });

        // Add appointment details in a bordered container
        const containerY = 230;
        const containerHeight = 200;
        
        // Draw container border
        doc.rect(margin, containerY, contentWidth, containerHeight)
           .lineWidth(1)
           .strokeColor('#cccccc')
           .stroke();
        
        // Add container title
        doc.font('Helvetica-Bold')
           .fontSize(14)
           .fillColor('#333333')
           .text('Appointment Details', margin + 10, containerY + 10);
        
        // Add horizontal line under container title
        doc.moveTo(margin + 10, containerY + 30)
           .lineTo(pageWidth - margin - 10, containerY + 30)
           .lineWidth(1)
           .strokeColor('#eeeeee')
           .stroke();

        // Add appointment details with labels
        const detailStartY = containerY + 45;
        const lineHeight = 20;
        
        doc.font('Helvetica-Bold')
           .fontSize(12)
           .fillColor('#555555')
           .text('Appointment ID:', margin + 20, detailStartY);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${appointment.id}`, margin + 150, detailStartY);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Patient Name:', margin + 20, detailStartY + lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${appointment.user}`, margin + 150, detailStartY + lineHeight);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Doctor:', margin + 20, detailStartY + 2 * lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${doctor ? doctor.name : 'Unknown'}`, margin + 150, detailStartY + 2 * lineHeight);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Specialty:', margin + 20, detailStartY + 3 * lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${doctor ? doctor.specialty : 'Unknown'}`, margin + 150, detailStartY + 3 * lineHeight);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Date:', margin + 20, detailStartY + 4 * lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${appointment.date}`, margin + 150, detailStartY + 4 * lineHeight);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Time:', margin + 20, detailStartY + 5 * lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${appointment.time}`, margin + 150, detailStartY + 5 * lineHeight);
        
        doc.font('Helvetica-Bold')
           .fillColor('#555555')
           .text('Reason:', margin + 20, detailStartY + 6 * lineHeight);
        
        doc.font('Helvetica')
           .fillColor('black')
           .text(`${appointment.reason}`, margin + 150, detailStartY + 6 * lineHeight, {
               width: contentWidth - 180
           });

        // Add important notice section
        const noticeY = containerY + containerHeight + 20;
        doc.rect(margin, noticeY, contentWidth, 120)
           .lineWidth(1)
           .strokeColor('#007bff')
           .stroke();
        
        doc.rect(margin, noticeY, contentWidth, 25)
           .fill('#007bff');
        
        doc.font('Helvetica-Bold')
           .fontSize(12)
           .fillColor('white')
           .text('Important Notice', margin + 10, noticeY + 7);
        
        doc.font('Helvetica')
           .fontSize(11)
           .fillColor('black')
           .text('Please arrive 10 minutes before your scheduled appointment time.', margin + 20, noticeY + 35, {
               width: contentWidth - 40
           });
        
        doc.text('Bring this letter and your ID for verification.', margin + 20, noticeY + 55, {
               width: contentWidth - 40
           });

        doc.text('For hospital directions:', margin + 20, noticeY + 75, {
               width: contentWidth - 40
           });
        
        doc.font('Helvetica-Bold')
           .fillColor('#007bff')
           .text('https://maps.app.goo.gl/fyA1h9V7Noy6E8H66', margin + 20, noticeY + 90, {
               width: contentWidth - 40,
               link: 'https://maps.app.goo.gl/fyA1h9V7Noy6E8H66'
           });

        // Add footer
        const footerY = doc.page.height - 50;
        doc.moveTo(margin, footerY - 20)
           .lineTo(pageWidth - margin, footerY - 20)
           .lineWidth(1)
           .strokeColor('#cccccc')
           .stroke();
        
        doc.font('Helvetica')
           .fontSize(10)
           .fillColor('#888888')
           .text('© 2023 Dhanvanthari Health Care. All rights reserved.', margin, footerY, {
               width: contentWidth,
               align: 'center'
           });

        doc.end();

    } catch (error) {
        console.error('Error generating appointment letter PDF:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Get all appointments (admin only)
app.get('/admin/appointments', adminAuth, async (req, res) => {
    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        
        // Enrich with user and doctor names
        const users = await readData(USERS_FILE);
        const doctors = await readData(DOCTORS_FILE);
        
        const enrichedAppointments = appointments.map(appointment => {
            const user = users.find(u => u.username === appointment.user);
            const doctor = doctors.find(d => d.id === appointment.doctorId);
            return {
                ...appointment,
                user_name: user ? user.username : 'Unknown',
                doctor_name: doctor ? doctor.name : 'Unknown'
            };
        });
        
        res.json(enrichedAppointments);
    } catch (error) {
        console.error('Error fetching appointments:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Get user appointments (user only)
app.get('/user/appointments', userAuth, async (req, res) => {
    const username = req.session?.user?.username;
    
    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        const doctors = await readData(DOCTORS_FILE);
        
        // Filter appointments for the current user
        const userAppointments = appointments
            .filter(appointment => appointment.user === username)
            .map(appointment => {
                const doctor = doctors.find(d => d.id === appointment.doctorId);
                return {
                    ...appointment,
                    doctor_name: doctor ? doctor.name : 'Unknown'
                };
            });
        
        res.json(userAppointments);
    } catch (error) {
        console.error('Error fetching user appointments:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Get single appointment details (user only)
app.get('/user/appointments/:id', userAuth, async (req, res) => {
    const appointmentId = parseInt(req.params.id);
    const username = req.session?.user?.username;

    try {
        const appointments = await readData(APPOINTMENTS_FILE);
        const doctors = await readData(DOCTORS_FILE);
        const appointment = appointments.find(a => a.id === appointmentId && a.user === username);

        if (!appointment) {
            return res.status(404).json({ error: true, message: 'Appointment not found' });
        }

        const doctor = doctors.find(d => d.id === appointment.doctorId);
        
        // Enrich appointment with doctor details
        const enrichedAppointment = {
            ...appointment,
            doctor_name: doctor ? doctor.name : 'Unknown',
            doctor_specialty: doctor ? doctor.specialty : 'Unknown'
        };

        res.json(enrichedAppointment);
    } catch (error) {
        console.error('Error fetching appointment details:', error);
        res.status(500).json({ error: true, message: 'Internal server error' });
    }
});

// Get all users (admin only)
app.get('/api/users', adminAuth, async (req, res) => {
    try {
        const users = await readData(USERS_FILE);
        // Return only username and email (exclude passwords)
        const userData = users.map(user => ({
            username: user.username,
            email: user.email
        }));
        res.json(userData);
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Delete user (admin only)
app.delete('/admin/users/:username', adminAuth, async (req, res) => {
    const username = req.params.username;
    
    try {
        const users = await readData(USERS_FILE);
        const index = users.findIndex(user => user.username === username);
        
        if (index === -1) {
            return res.status(404).json({ message: 'User not found' });
        }
        
        users.splice(index, 1);
        await writeData(USERS_FILE, users);
        
        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        console.error('Error deleting user:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Get doctors (for users)
app.get('/user/doctors', async (req, res) => {
    try {
        const doctors = await readData(DOCTORS_FILE);
        res.json(doctors);
    } catch (error) {
        console.error('Error fetching doctors:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

app.get('/admin_dashboard', adminAuth, (req, res) => {
    res.sendFile(__dirname + '/public/admin_dashboard.html');
});

// Admin reports page
app.get('/admin/reports', adminAuth, (req, res) => {
    res.sendFile(__dirname + '/public/admin_reports.html');
});

// User logout
app.get('/user/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Error destroying session:', err);
            return res.status(500).json({ message: 'Error logging out' });
        }
        res.redirect('/user_login.html');
    });
});

// Admin logout
app.get('/admin/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Error destroying session:', err);
            return res.status(500).json({ message: 'Error logging out' });
        }
        res.redirect('/admin_login.html');
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`Doctor Appointment System backend running on http://localhost:${PORT}`);
});
