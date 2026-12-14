#include <iostream>
#include "UuidAuth.h"

int main()
{
    std::cout << "Checking System UUID authorization..." << std::endl;
    std::cout << "System UUID: " << UuidAuth::GetSystemUuid() << std::endl;

    if (!UuidAuth::VerifySystem())
    {
        std::cerr << "[DENIED] Invalid Secret Key, unregistered UUID, or banned user." << std::endl;
        return 1;
    }

    std::cout << "[AUTHORIZED] Access granted! Running protected application..." << std::endl;
    return 0;
}
