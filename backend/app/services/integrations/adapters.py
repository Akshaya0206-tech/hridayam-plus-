"""Mock adapters for future government integrations. None contacts a live system."""
from abc import ABC, abstractmethod


class IntegrationAdapter(ABC):
    key: str
    name: str
    purpose: str

    @abstractmethod
    def sample_exchange(self) -> dict: ...

    def status(self) -> dict:
        return {"key": self.key, "name": self.name, "purpose": self.purpose, "mode": "mock", "connected": False,
                "sample": self.sample_exchange()}


class NpNcdMock(IntegrationAdapter):
    key, name, purpose = "np_ncd", "NP-NCD register", "Look up an existing NCD registration"

    def sample_exchange(self):
        return {"request": {"registration_id": "NCD-DEMO-001"}, "response": {"mock": True, "conditions": ["diabetes"]}}


class AbdmMock(IntegrationAdapter):
    key, name, purpose = "abdm", "ABDM", "Consent-based health record exchange"

    def sample_exchange(self):
        return {"request": {"consent_artefact": "demo"}, "response": {"mock": True, "status": "GRANTED"}}


class AbhaMock(IntegrationAdapter):
    key, name, purpose = "abha", "ABHA", "Link a patient's health account number"

    def sample_exchange(self):
        return {"request": {"abha_number": "00-0000-0000-0000"}, "response": {"mock": True, "verified": False}}


class FhirMock(IntegrationAdapter):
    key, name, purpose = "fhir", "FHIR exchange", "Share the Echo result as a FHIR Observation"

    def sample_exchange(self):
        return {"resourceType": "Observation", "status": "final", "code": {"text": "Left ventricular ejection fraction"},
                "valueQuantity": {"value": 35, "unit": "%"}, "note": [{"text": "Synthetic sample"}]}


class ESanjeevaniMock(IntegrationAdapter):
    key, name, purpose = "esanjeevani", "eSanjeevani", "Request a teleconsultation"

    def sample_exchange(self):
        return {"request": {"speciality": "cardiology"}, "response": {"mock": True, "token": "DEMO-TOKEN"}}


class HospitalAppointmentsMock(IntegrationAdapter):
    key, name, purpose = "hospital_appointments", "Hospital appointment system", "Publish and receive Echo slots"

    def sample_exchange(self):
        return {"request": {"service": "ECHO"}, "response": {"mock": True, "slots": 0}}


ADAPTERS: list[IntegrationAdapter] = [
    NpNcdMock(), AbdmMock(), AbhaMock(), FhirMock(), ESanjeevaniMock(), HospitalAppointmentsMock()
]
