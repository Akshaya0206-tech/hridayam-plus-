"""Fictional health network. Every place and person below is invented."""

DISTRICTS = [("Maruthampettai", "MRP"), ("Neithalur", "NTL"), ("Kurinjipuram", "KRJ")]

# name, type, district, (daily Echo slots, minutes) or None
HOSPITALS = [
    ("District Hospital Maruthampettai", "DH", 0, (10, 30)),
    ("CHC Alampatti", "CHC", 0, None),
    ("CHC Vellarikulam", "CHC", 1, (6, 30)),
    ("CHC Kadalmedu", "CHC", 1, None),
    ("District Hospital Kurinjipuram", "DH", 2, (8, 30)),
    ("CHC Thenmalai Nagar", "CHC", 2, (4, 45)),
]
# name, district, linked Echo sites (index in HOSPITALS, nearest first), ECG device
PHCS = [
    ("PHC Poonthottam", 0, (0, 2), "CardioTrace 12A"),
    ("PHC Arasur", 0, (0, 2), "CardioTrace 12A"),
    ("PHC Melakulam", 0, (0,), "HeartLine D1"),
    ("PHC Sirukarai", 0, (0, 2), "HeartLine D1"),
    ("PHC Neerodai", 1, (2, 0), "CardioTrace 12A"),
    ("PHC Uppalam", 1, (2, 0), "HeartLine D1"),
    ("PHC Panaiyur Thoppu", 1, (2,), "CardioTrace 12A"),
    ("PHC Malaiyadi", 2, (4, 5), "CardioTrace 12A"),
    ("PHC Kuravanur", 2, (5, 4), "HeartLine D1"),
    ("PHC Sengadu", 2, (5, 4), "CardioTrace 12A"),
]

FEATURED = [
    ("DEMO-1", "nurse@hridayam.demo", "Meena Selvaraj", "nurse"),
    ("DEMO-2", "doctor@hridayam.demo", "Dr. Arvind Raman", "medical_officer"),
    ("DEMO-3", "echo@hridayam.demo", "Dr. Farida Begum", "echo_doctor"),
    ("DEMO-4", "asha@hridayam.demo", "Kavitha Murugan", "asha"),
    ("DEMO-5", "admin@hridayam.demo", "Joseph Mathew", "programme_officer"),
]
STAFF_NAMES = [
    "Revathi Anand", "Sundar Pillai", "Mary Philomena", "Gopal Natarajan", "Anitha Suresh", "Bala Krishnan", "Jamuna Devi", "Ravi Shankar",
    "Selvi Kannan", "Nirmala Joshi", "Imran Sheriff", "Padma Lakshman", "Karthik Mohan", "Usha Venkat", "Daniel Raj", "Geetha Mani",
    "Hari Prasad", "Indira Balan", "Jaya Kumar", "Kala Iyer", "Latha Mohan", "Mohan Das", "Nandini Rao", "Om Prakash", "Prema Arul",
    "Rajan Varma", "Sarala Nair", "Tamil Arasan", "Uma Maheswari", "Vasanth Kumar",
]
# Two more doctors for each PHC, in the order of PHCS, so the nurse has a choice.
EXTRA_DOCTORS = [
    ("Dr. Priya Raghavan", "Dr. Thomas George"), ("Dr. Leela Menon", "Dr. Farook Ali"), ("Dr. Deepa Sridhar", "Dr. Manoj Pandian"),
    ("Dr. Shalini Bose", "Dr. Victor Samuel"), ("Dr. Ayesha Khan", "Dr. Naveen Chandran"), ("Dr. Malini Subbu", "Dr. Prakash Rao"),
    ("Dr. Grace Joseph", "Dr. Senthil Nathan"), ("Dr. Vidya Ramesh", "Dr. Yusuf Kareem"), ("Dr. Kavya Mohan", "Dr. Ashok Kumaran"),
    ("Dr. Divya Suresh", "Dr. Peter Rozario"),
]
FEMALE = ["Valli", "Chitra", "Rani", "Saroja", "Parvathi", "Mallika", "Fathima", "Kamala", "Deivanai", "Stella", "Amudha", "Ponni", "Thenmozhi", "Bhavani", "Rukmani"]
MALE = ["Murugan", "Velu", "Rajendran", "Abdul", "Perumal", "Anthony", "Sekar", "Palani", "Ganesan", "Mani", "Kumaresan", "Durai", "Ismail", "Natesan", "Babu"]
INITIALS = "ABCDEGJKMNPRSTV"
VILLAGES = ["Keezhtheru", "Vadakkupatti", "Pudhukudiyiruppu", "Aathangarai", "Kovilpalayam", "Mandhaiveli"]
